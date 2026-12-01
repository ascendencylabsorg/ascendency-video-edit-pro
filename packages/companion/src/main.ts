#!/usr/bin/env bun
/**
 * Ascendency Video Edit Pro companion: lets a local agent (Claude Code, Codex or any MCP client) direct the editor
 * open in your browser.
 *
 *   Agent  <-- MCP over stdio -->  companion  <-- WebSocket on 127.0.0.1 -->  editor tab
 *
 * Security model:
 * - Listens on 127.0.0.1 only, and accepts WebSocket upgrades only from the editor's own origins.
 * - The editor must present a one-time pairing code that this process prints to the terminal (stderr).
 * - The agent gets five tools. Every edit is a typed plan that the editor validates; it is shown to the person and
 *   applied only when they press Accept. There is no tool that changes protection, reads files or runs commands.
 * - Disconnecting in the editor, or stopping this process, revokes access; queued requests fail.
 */
import { randomInt, randomUUID } from "node:crypto";
import {
	AGENT_TOOLS,
	BRIDGE_DEFAULT_PORT,
	BRIDGE_PATH,
	BRIDGE_PROTOCOL_VERSION,
	TOOL_DESCRIPTIONS,
	isAgentTool,
	type AgentTool,
	type BrowserToCompanion,
	type CompanionToBrowser,
} from "../../../apps/web/src/ai/bridge/protocol";
import { ALLOWED_ORIGINS, isAllowedOrigin } from "./origins";

const VERSION = "0.1.0";
const MCP_PROTOCOL_VERSION = "2025-06-18";
const PROPOSAL_TIMEOUT_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 30 * 1000;

const port = Number(process.env.ASCENDENCY_BRIDGE_PORT ?? BRIDGE_DEFAULT_PORT);
let pairingCode = String(randomInt(0, 1_000_000)).padStart(6, "0");
let agentName = "agent";

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> };
const pending = new Map<string, Pending>();
let editor: { send: (message: CompanionToBrowser) => void; close: () => void } | null = null;

const log = (message: string) => process.stderr.write(`[ascendency-companion] ${message}\n`);

function failAllPending(reason: string) {
	for (const [id, entry] of pending) {
		clearTimeout(entry.timer);
		entry.reject(new Error(reason));
		pending.delete(id);
	}
}

function callEditor({ tool, args }: { tool: AgentTool; args: Record<string, unknown> }): Promise<unknown> {
	if (!editor) {
		return Promise.reject(
			new Error(`No editor is connected. Open the editor, go to Director, choose "Connect an agent" and enter the code ${pairingCode}.`),
		);
	}
	const id = randomUUID();
	const timeout = tool === "propose_edit_plan" ? PROPOSAL_TIMEOUT_MS : REQUEST_TIMEOUT_MS;
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => {
			pending.delete(id);
			reject(new Error(`The editor did not answer ${tool} within ${timeout / 1000} s`));
		}, timeout);
		pending.set(id, { resolve, reject, timer });
		editor?.send({ type: "request", id, tool, args });
	});
}

Bun.serve<{ paired: boolean }>({
	hostname: "127.0.0.1",
	port,
	fetch(request, server) {
		const url = new URL(request.url);
		if (url.pathname !== BRIDGE_PATH) return new Response("Not found", { status: 404 });
		const origin = request.headers.get("origin");
		if (!isAllowedOrigin(origin)) {
			log(`refused a connection from origin ${origin ?? "(none)"}`);
			return new Response("Origin not allowed", { status: 403 });
		}
		if (server.upgrade(request, { data: { paired: false } })) return undefined;
		return new Response("Expected a WebSocket upgrade", { status: 426 });
	},
	websocket: {
		message(socket, raw) {
			let message: BrowserToCompanion;
			try {
				message = JSON.parse(String(raw)) as BrowserToCompanion;
			} catch {
				socket.close(1003, "Invalid JSON");
				return;
			}
			const send = (reply: CompanionToBrowser) => socket.send(JSON.stringify(reply));
			if (!socket.data.paired) {
				if (message.type !== "hello" || message.protocol !== BRIDGE_PROTOCOL_VERSION || message.pairingCode !== pairingCode) {
					send({ type: "rejected", reason: "That pairing code is not right. Check the code in the companion's terminal." });
					socket.close(4001, "Pairing failed");
					return;
				}
				editor?.close();
				socket.data.paired = true;
				editor = { send, close: () => socket.close(4000, "Replaced by a newer editor connection") };
				pairingCode = String(randomInt(0, 1_000_000)).padStart(6, "0");
				send({ type: "welcome", agentName, sessionId: randomUUID() });
				log(`editor connected. New pairing code for the next connection: ${pairingCode}`);
				return;
			}
			if (message.type === "response") {
				const entry = pending.get(message.id);
				if (!entry) return;
				clearTimeout(entry.timer);
				pending.delete(message.id);
				if (message.ok) entry.resolve(message.result);
				else entry.reject(new Error(message.error));
			} else if (message.type === "bye") {
				log(`editor disconnected: ${message.reason}`);
				socket.close(1000, "bye");
			}
		},
		close(socket) {
			if (socket.data.paired) {
				editor = null;
				failAllPending("The editor disconnected; access is revoked.");
				log("editor connection closed");
			}
		},
	},
});

log(`listening on ws://127.0.0.1:${port}${BRIDGE_PATH} (accepted origins: ${ALLOWED_ORIGINS.join(", ")})`);
log(`pairing code: ${pairingCode}  (Editor > Director > Connect an agent)`);

// ---- MCP over stdio (JSON-RPC 2.0, one message per line) ----

const toolSchemas: Record<AgentTool, object> = {
	get_project_context: { type: "object", properties: {}, additionalProperties: false },
	list_looks: { type: "object", properties: {}, additionalProperties: false },
	validate_edit_plan: {
		type: "object",
		properties: { plan: { type: "object", description: "An EditPlan (schemaVersion 1). See get_project_context and list_looks." } },
		required: ["plan"],
	},
	propose_edit_plan: {
		type: "object",
		properties: {
			plan: { type: "object", description: "An EditPlan (schemaVersion 1)." },
			rationale: { type: "array", items: { type: "string" }, description: "Short reasons the person will read beside the preview." },
		},
		required: ["plan"],
	},
	get_edit_history: { type: "object", properties: {}, additionalProperties: false },
};

const write = (message: object) => process.stdout.write(`${JSON.stringify(message)}\n`);

async function handle(message: { id?: number | string; method?: string; params?: Record<string, unknown> }) {
	const { id, method, params } = message;
	if (method === "initialize") {
		const clientInfo = params?.clientInfo as { name?: string } | undefined;
		if (clientInfo?.name) agentName = clientInfo.name;
		write({
			jsonrpc: "2.0",
			id,
			result: {
				protocolVersion: MCP_PROTOCOL_VERSION,
				capabilities: { tools: {} },
				serverInfo: { name: "ascendency-video-edit-pro", version: VERSION },
				instructions:
					"Direct the Ascendency Video Edit Pro editor open in the user's browser. Read get_project_context first. Propose small, typed edit plans; the user accepts each one. Never try to work around protected elements.",
			},
		});
		return;
	}
	if (method === "ping") return write({ jsonrpc: "2.0", id, result: {} });
	if (method === "tools/list") {
		return write({
			jsonrpc: "2.0",
			id,
			result: { tools: AGENT_TOOLS.map((name) => ({ name, description: TOOL_DESCRIPTIONS[name], inputSchema: toolSchemas[name] })) },
		});
	}
	if (method === "tools/call") {
		const name = params?.name;
		const args = (params?.arguments ?? {}) as Record<string, unknown>;
		if (!isAgentTool(name)) {
			return write({ jsonrpc: "2.0", id, error: { code: -32602, message: `Unknown tool: ${String(name)}` } });
		}
		try {
			const result = await callEditor({ tool: name, args });
			write({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] } });
		} catch (error) {
			write({
				jsonrpc: "2.0",
				id,
				result: { isError: true, content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }] },
			});
		}
		return;
	}
	if (id !== undefined) write({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
}

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk: string) => {
	buffer += chunk;
	let newline = buffer.indexOf("\n");
	while (newline >= 0) {
		const line = buffer.slice(0, newline).trim();
		buffer = buffer.slice(newline + 1);
		if (line) {
			try {
				void handle(JSON.parse(line));
			} catch {
				write({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
			}
		}
		newline = buffer.indexOf("\n");
	}
});
process.stdin.on("end", () => {
	failAllPending("The agent session ended.");
	editor?.close();
	process.exit(0);
});
