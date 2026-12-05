import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";

const PORT = 47900 + Math.floor(Math.random() * 50);
const BRIDGE = `ws://127.0.0.1:${PORT}/bridge`;
const ORIGIN = "https://editor.ascendencylabs.org";

let proc: ReturnType<typeof Bun.spawn>;
let stderr = "";
const stdoutLines: string[] = [];

function pairingCode(): string {
	const matches = [
		...stderr.matchAll(/pairing code(?: for the next connection)?: (\d{6})/gi),
	];
	return matches.at(-1)?.[1] ?? "";
}

async function until(check: () => boolean, label: string, timeoutMs = 5000) {
	const start = Date.now();
	while (!check()) {
		if (Date.now() - start > timeoutMs)
			throw new Error(`timed out waiting for ${label}`);
		await Bun.sleep(20);
	}
}

let nextId = 1;
async function mcp(
	method: string,
	params: object = {},
): Promise<Record<string, unknown>> {
	const id = nextId++;
	(proc.stdin as import("bun").FileSink).write(
		`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`,
	);
	let reply: Record<string, unknown> | undefined;
	await until(() => {
		reply = stdoutLines
			.map((line) => JSON.parse(line))
			.find((message) => message.id === id);
		return reply !== undefined;
	}, method);
	return reply as Record<string, unknown>;
}

function openEditor({ origin = ORIGIN }: { origin?: string } = {}) {
	// Bun's client accepts headers, which a browser sets itself; this lets the test present an Origin.
	return new WebSocket(BRIDGE, {
		headers: { Origin: origin },
	} as unknown as string[]);
}

beforeAll(async () => {
	proc = Bun.spawn(["bun", join(import.meta.dir, "../src/main.ts")], {
		env: { ...process.env, ASCENDENCY_BRIDGE_PORT: String(PORT) },
		stdin: "pipe",
		stdout: "pipe",
		stderr: "pipe",
	});
	void (async () => {
		for await (const chunk of proc.stderr as ReadableStream<Uint8Array>)
			stderr += new TextDecoder().decode(chunk);
	})();
	void (async () => {
		let buffer = "";
		for await (const chunk of proc.stdout as ReadableStream<Uint8Array>) {
			buffer += new TextDecoder().decode(chunk);
			const lines = buffer.split("\n");
			buffer = lines.pop() ?? "";
			stdoutLines.push(...lines.filter(Boolean));
		}
	})();
	await until(() => pairingCode().length === 6, "pairing code");
});

afterAll(() => proc.kill());

describe("companion", () => {
	test("speaks MCP: initialize records the agent's name and lists exactly thirteen tools", async () => {
		const init = await mcp("initialize", {
			protocolVersion: "2025-06-18",
			clientInfo: { name: "claude-code", version: "test" },
			capabilities: {},
		});
		expect(
			(init.result as { serverInfo: { name: string } }).serverInfo.name,
		).toBe("ascendency-video-edit-pro");
		const list = await mcp("tools/list");
		const names = (list.result as { tools: { name: string }[] }).tools.map(
			(tool) => tool.name,
		);
		expect(names).toEqual([
			"get_project_context",
			"list_looks",
			"list_library",
			"validate_edit_plan",
			"propose_edit_plan",
			"get_edit_history",
			"list_bookmarks",
			"get_playhead",
			"list_clips",
			"get_selection",
			"list_transitions",
			"list_transition_presets",
			"get_timeline_summary",
		]);
	});

	test("tools fail clearly when no editor is connected", async () => {
		const reply = await mcp("tools/call", {
			name: "get_project_context",
			arguments: {},
		});
		const result = reply.result as {
			isError: boolean;
			content: { text: string }[];
		};
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("No editor is connected");
	});

	test("refuses unknown tools", async () => {
		const reply = await mcp("tools/call", {
			name: "run_shell",
			arguments: { command: "ls" },
		});
		expect((reply.error as { message: string }).message).toContain(
			"Unknown tool",
		);
	});

	test("refuses connections from other websites", async () => {
		const response = await fetch(`http://127.0.0.1:${PORT}/bridge`, {
			headers: {
				Origin: "https://evil.example",
				Upgrade: "websocket",
				Connection: "Upgrade",
				"Sec-WebSocket-Key": btoa(
					String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))),
				),
				"Sec-WebSocket-Version": "13",
			},
		});
		expect(response.status).toBe(403);
	});

	test("rejects a wrong pairing code", async () => {
		const socket = openEditor();
		const messages: string[] = [];
		socket.onmessage = (event) => messages.push(String(event.data));
		await until(() => socket.readyState === WebSocket.OPEN, "socket open");
		socket.send(
			JSON.stringify({
				type: "hello",
				protocol: 1,
				pairingCode: "000000" === pairingCode() ? "111111" : "000000",
				client: "test",
			}),
		);
		await until(() => messages.length > 0, "rejection");
		expect(JSON.parse(messages[0]).type).toBe("rejected");
	});

	test("with the right code, an agent's call reaches the editor and its answer comes back; the code is then rotated", async () => {
		const code = pairingCode();
		const socket = openEditor();
		const received: Record<string, unknown>[] = [];
		socket.onmessage = (event) => {
			const message = JSON.parse(String(event.data));
			received.push(message);
			if (message.type === "request") {
				socket.send(
					JSON.stringify({
						type: "response",
						id: message.id,
						ok: true,
						result: { revisionId: "rev_0000000000000001", tool: message.tool },
					}),
				);
			}
		};
		await until(() => socket.readyState === WebSocket.OPEN, "socket open");
		socket.send(
			JSON.stringify({
				type: "hello",
				protocol: 1,
				pairingCode: code,
				client: "test",
			}),
		);
		await until(
			() => received.some((message) => message.type === "welcome"),
			"welcome",
		);
		expect(
			received.find((message) => message.type === "welcome")?.agentName,
		).toBe("claude-code");

		const reply = await mcp("tools/call", {
			name: "get_project_context",
			arguments: {},
		});
		const text = (reply.result as { content: { text: string }[] }).content[0]
			.text;
		expect(JSON.parse(text)).toEqual({
			revisionId: "rev_0000000000000001",
			tool: "get_project_context",
		});
		await until(() => pairingCode() !== code, "rotated code");

		socket.close();
		await Bun.sleep(100);
		const after = await mcp("tools/call", {
			name: "get_project_context",
			arguments: {},
		});
		expect((after.result as { isError: boolean }).isError).toBe(true);
	});

	test("rejects malformed agent requests with Invalid Request and keeps serving", async () => {
		(proc.stdin as import("bun").FileSink).write("null\n");
		(proc.stdin as import("bun").FileSink).write(
			`${JSON.stringify({ jsonrpc: "2.0", id: 9001, method: 42 })}\n`,
		);
		await until(
			() => stdoutLines.some((line) => JSON.parse(line).id === 9001),
			"invalid request reply",
		);
		const reply = stdoutLines
			.map((line) => JSON.parse(line))
			.find((message) => message.id === 9001);
		expect(reply.error.code).toBe(-32600);
		expect((await mcp("ping")).result).toEqual({});
	});

	test("a paired editor cannot fake success: a non-boolean ok is refused and the call fails", async () => {
		const code = pairingCode();
		const socket = openEditor();
		const received: Record<string, unknown>[] = [];
		let closed = false;
		socket.onclose = () => (closed = true);
		socket.onmessage = (event) => {
			const message = JSON.parse(String(event.data));
			received.push(message);
			if (message.type === "request")
				socket.send(
					JSON.stringify({
						type: "response",
						id: message.id,
						ok: "false",
						result: "INJECTED",
					}),
				);
		};
		await until(() => socket.readyState === WebSocket.OPEN, "socket open");
		socket.send(
			JSON.stringify({
				type: "hello",
				protocol: 1,
				pairingCode: code,
				client: "test",
			}),
		);
		await until(
			() => received.some((message) => message.type === "welcome"),
			"welcome",
		);
		const reply = await mcp("tools/call", {
			name: "get_project_context",
			arguments: {},
		});
		expect((reply.result as { isError?: boolean }).isError).toBe(true);
		expect(JSON.stringify(reply)).not.toContain("INJECTED");
		await until(() => closed, "socket closed after an invalid message");
	});

	test("a null message from the editor closes that connection without stopping the companion", async () => {
		const socket = openEditor();
		let closed = false;
		socket.onclose = () => (closed = true);
		await until(() => socket.readyState === WebSocket.OPEN, "socket open");
		socket.send("null");
		await until(() => closed, "closed");
		expect((await mcp("ping")).result).toEqual({});
	});

	test("five wrong pairing codes replace the code", async () => {
		const code = pairingCode();
		const wrong = code === "000000" ? "111111" : "000000";
		for (let attempt = 0; attempt < 5; attempt += 1) {
			const socket = openEditor();
			let closed = false;
			socket.onclose = () => (closed = true);
			await until(() => socket.readyState === WebSocket.OPEN, "socket open");
			socket.send(
				JSON.stringify({
					type: "hello",
					protocol: 1,
					pairingCode: wrong,
					client: "test",
				}),
			);
			await until(() => closed, "closed");
		}
		await until(() => pairingCode() !== code, "replaced code");
		expect(stderr).toContain("5 wrong pairing codes");
	});
});
