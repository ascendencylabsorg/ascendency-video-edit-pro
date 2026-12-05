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
	browserMessageSchema,
	mcpRequestSchema,
	type AgentTool,
	type CompanionToBrowser,
} from "../../../apps/web/src/ai/bridge/protocol";
import { ALLOWED_ORIGINS, isAllowedOrigin } from "./origins";

const VERSION = "0.1.0";
const MCP_PROTOCOL_VERSION = "2025-06-18";
const PROPOSAL_TIMEOUT_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 30 * 1000;
/** A pairing code is valid for ten minutes and for five wrong guesses, whichever comes first. */
const PAIRING_CODE_LIFETIME_MS = boundedLifetime({
	value: process.env.ASCENDENCY_PAIRING_LIFETIME_MS,
});

/** Tests may shorten the lifetime; anything missing or outside 1 s–10 min means the 10-minute default. */
function boundedLifetime({ value }: { value: string | undefined }): number {
	const parsed = Number(value);
	return Number.isFinite(parsed) && parsed >= 1000 && parsed <= 10 * 60 * 1000
		? parsed
		: 10 * 60 * 1000;
}
const MAX_FAILED_PAIRINGS = 5;

const port = Number(process.env.ASCENDENCY_BRIDGE_PORT ?? BRIDGE_DEFAULT_PORT);
let pairingCode = "";
let pairingCodeIssuedAt = 0;
let failedPairings = 0;
/** Codes that expired recently: an attempt with one is told it expired, not that it is wrong. */
const expiredCodes = new Set<string>();
let expiryTimer: ReturnType<typeof setTimeout> | undefined;

function issuePairingCode(reason: string): void {
	if (reason === "The pairing code expired" && pairingCode) {
		expiredCodes.add(pairingCode);
		if (expiredCodes.size > 5)
			expiredCodes.delete(expiredCodes.values().next().value ?? "");
	}
	pairingCode = String(randomInt(0, 1_000_000)).padStart(6, "0");
	pairingCodeIssuedAt = Date.now();
	failedPairings = 0;
	// Renew on time, so the code shown is always usable; checking only on use made the first late attempt fail.
	if (expiryTimer) clearTimeout(expiryTimer);
	expiryTimer = setTimeout(
		() => issuePairingCode("The pairing code expired"),
		PAIRING_CODE_LIFETIME_MS,
	);
	expiryTimer.unref?.();
	process.stderr.write(
		`[ascendency-companion] ${reason}. Pairing code: ${pairingCode}  (Editor > Director > Connect an agent)\n`,
	);
}
let agentName = "agent";

type Pending = {
	resolve: (value: unknown) => void;
	reject: (error: Error) => void;
	timer: ReturnType<typeof setTimeout>;
};
const pending = new Map<string, Pending>();
let editor: {
	send: (message: CompanionToBrowser) => void;
	close: () => void;
} | null = null;

const log = (message: string) =>
	process.stderr.write(`[ascendency-companion] ${message}\n`);

function failAllPending(reason: string) {
	for (const [id, entry] of pending) {
		clearTimeout(entry.timer);
		entry.reject(new Error(reason));
		pending.delete(id);
	}
}

function callEditor({
	tool,
	args,
}: {
	tool: AgentTool;
	args: Record<string, unknown>;
}): Promise<unknown> {
	if (!editor) {
		return Promise.reject(
			new Error(
				`No editor is connected. Open the editor, go to Director, choose "Connect an agent" and enter the code ${pairingCode}.`,
			),
		);
	}
	const id = randomUUID();
	const timeout =
		tool === "propose_edit_plan" ? PROPOSAL_TIMEOUT_MS : REQUEST_TIMEOUT_MS;
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => {
			pending.delete(id);
			reject(
				new Error(
					`The editor did not answer ${tool} within ${timeout / 1000} s`,
				),
			);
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
		if (url.pathname !== BRIDGE_PATH)
			return new Response("Not found", { status: 404 });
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
			let json: unknown;
			try {
				json = JSON.parse(String(raw));
			} catch {
				socket.close(1003, "Invalid JSON");
				return;
			}
			const parsed = browserMessageSchema.safeParse(json);
			if (!parsed.success) {
				socket.close(1003, "Invalid message");
				return;
			}
			const message = parsed.data;
			const send = (reply: CompanionToBrowser) =>
				socket.send(JSON.stringify(reply));
			if (!socket.data.paired) {
				if (Date.now() - pairingCodeIssuedAt > PAIRING_CODE_LIFETIME_MS)
					issuePairingCode("The pairing code expired");
				if (
					message.type !== "hello" ||
					message.protocol !== BRIDGE_PROTOCOL_VERSION ||
					message.pairingCode !== pairingCode
				) {
					const expired =
						message.type === "hello" && expiredCodes.has(message.pairingCode);
					failedPairings += 1;
					send({
						type: "rejected",
						reason: expired
							? "That pairing code has expired (codes last 10 minutes). Ask your agent for a new code and enter it."
							: "That pairing code is not right. Ask your agent for the current code and enter it.",
					});
					socket.close(4001, "Pairing failed");
					if (failedPairings >= MAX_FAILED_PAIRINGS)
						issuePairingCode(
							`${MAX_FAILED_PAIRINGS} wrong pairing codes; the code was replaced`,
						);
					return;
				}
				editor?.close();
				socket.data.paired = true;
				editor = {
					send,
					close: () =>
						socket.close(4000, "Replaced by a newer editor connection"),
				};
				send({ type: "welcome", agentName, sessionId: randomUUID() });
				issuePairingCode("Editor connected; the code it used is spent");
				return;
			}
			if (message.type === "response") {
				const entry = pending.get(message.id);
				if (!entry) return;
				clearTimeout(entry.timer);
				pending.delete(message.id);
				if (message.ok === true) entry.resolve(message.result);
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

log(
	`listening on ws://127.0.0.1:${port}${BRIDGE_PATH} (accepted origins: ${ALLOWED_ORIGINS.join(", ")})`,
);
issuePairingCode("Ready");

// ---- MCP over stdio (JSON-RPC 2.0, one message per line) ----

const toolSchemas: Record<AgentTool, object> = {
	get_project_context: {
		type: "object",
		properties: {},
		additionalProperties: false,
	},
	list_looks: { type: "object", properties: {}, additionalProperties: false },
	validate_edit_plan: {
		type: "object",
		properties: {
			plan: {
				type: "object",
				description:
					"An EditPlan (schemaVersion 1). See get_project_context and list_looks.",
			},
		},
		required: ["plan"],
	},
	propose_edit_plan: {
		type: "object",
		properties: {
			plan: { type: "object", description: "An EditPlan (schemaVersion 1)." },
			rationale: {
				type: "array",
				items: { type: "string" },
				description: "Short reasons the person will read beside the preview.",
			},
		},
		required: ["plan"],
	},
	get_edit_history: {
		type: "object",
		properties: {},
		additionalProperties: false,
	},
	list_bookmarks: {
		type: "object",
		properties: {},
		additionalProperties: false,
	},
	get_playhead: {
		type: "object",
		properties: {},
		additionalProperties: false,
	},
	list_clips: {
		type: "object",
		properties: {},
		additionalProperties: false,
	},
	get_selection: {
		type: "object",
		properties: {},
		additionalProperties: false,
	},
	list_transitions: {
		type: "object",
		properties: {},
		additionalProperties: false,
	},
	list_transition_presets: {
		type: "object",
		properties: {},
		additionalProperties: false,
	},
	get_timeline_summary: {
		type: "object",
		properties: {},
		additionalProperties: false,
	},
};

const write = (message: object) =>
	process.stdout.write(`${JSON.stringify(message)}\n`);

async function handle(raw: unknown) {
	const parsed = mcpRequestSchema.safeParse(raw);
	if (!parsed.success) {
		const id =
			typeof raw === "object" &&
			raw !== null &&
			"id" in raw &&
			(typeof raw.id === "string" || typeof raw.id === "number")
				? raw.id
				: null;
		return write({
			jsonrpc: "2.0",
			id,
			error: { code: -32600, message: "Invalid Request" },
		});
	}
	const { id, method, params } = parsed.data;
	if (method === "initialize") {
		const clientInfo = params?.clientInfo;
		if (
			typeof clientInfo === "object" &&
			clientInfo !== null &&
			"name" in clientInfo &&
			typeof clientInfo.name === "string"
		) {
			agentName = clientInfo.name.slice(0, 100);
		}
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
			result: {
				tools: AGENT_TOOLS.map((name) => ({
					name,
					description: TOOL_DESCRIPTIONS[name],
					inputSchema: toolSchemas[name],
				})),
			},
		});
	}
	if (method === "tools/call") {
		const name = params?.name;
		const rawArgs = params?.arguments ?? {};
		if (
			typeof rawArgs !== "object" ||
			rawArgs === null ||
			Array.isArray(rawArgs)
		) {
			return write({
				jsonrpc: "2.0",
				id,
				error: { code: -32602, message: "Tool arguments must be an object" },
			});
		}
		const args = Object.fromEntries(Object.entries(rawArgs));
		if (!isAgentTool(name)) {
			return write({
				jsonrpc: "2.0",
				id,
				error: { code: -32602, message: `Unknown tool: ${String(name)}` },
			});
		}
		try {
			const result = await callEditor({ tool: name, args });
			write({
				jsonrpc: "2.0",
				id,
				result: {
					content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
				},
			});
		} catch (error) {
			write({
				jsonrpc: "2.0",
				id,
				result: {
					isError: true,
					content: [
						{
							type: "text",
							text: error instanceof Error ? error.message : String(error),
						},
					],
				},
			});
		}
		return;
	}
	if (id !== undefined)
		write({
			jsonrpc: "2.0",
			id,
			error: { code: -32601, message: `Method not found: ${method}` },
		});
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
				write({
					jsonrpc: "2.0",
					id: null,
					error: { code: -32700, message: "Parse error" },
				});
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
