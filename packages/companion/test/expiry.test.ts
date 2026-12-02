import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";

/**
 * Pairing codes expire after a set time (10 minutes in normal use). They used to be checked only when someone tried
 * to connect, so the first attempt after expiry always failed, and it was told the code was "not right" (seen live on
 * 2 Dec 2026). Codes now renew on time, and an expired code is named as expired.
 */
const PORT = 47950 + Math.floor(Math.random() * 40);
const LIFETIME_MS = 1200;
let proc: ReturnType<typeof Bun.spawn>;
let stderr = "";

const codes = () => [...stderr.matchAll(/Pairing code: (\d{6})/g)].map((match) => match[1]);

async function until({ check, label, timeoutMs = 6000 }: { check: () => boolean; label: string; timeoutMs?: number }) {
	const start = Date.now();
	while (!check()) {
		if (Date.now() - start > timeoutMs) throw new Error(`timed out waiting for ${label}`);
		await Bun.sleep(20);
	}
}

async function hello({ code }: { code: string }): Promise<Record<string, unknown>> {
	const socket = new WebSocket(`ws://127.0.0.1:${PORT}/bridge`, { headers: { Origin: "https://editor.ascendencylabs.org" } } as unknown as string[]);
	const messages: Record<string, unknown>[] = [];
	socket.onmessage = (event) => messages.push(JSON.parse(String(event.data)));
	await until({ check: () => socket.readyState === WebSocket.OPEN, label: "socket open" });
	socket.send(JSON.stringify({ type: "hello", protocol: 1, pairingCode: code, client: "test" }));
	await until({ check: () => messages.length > 0, label: "reply" });
	socket.close();
	return messages[0];
}

beforeAll(async () => {
	proc = Bun.spawn(["bun", join(import.meta.dir, "../src/main.ts")], {
		env: { ...process.env, ASCENDENCY_BRIDGE_PORT: String(PORT), ASCENDENCY_PAIRING_LIFETIME_MS: String(LIFETIME_MS) },
		stdin: "pipe",
		stdout: "pipe",
		stderr: "pipe",
	});
	void (async () => {
		for await (const chunk of proc.stderr as ReadableStream<Uint8Array>) stderr += new TextDecoder().decode(chunk);
	})();
	await until({ check: () => codes().length === 1, label: "first pairing code" });
});

afterAll(() => proc.kill());

describe("pairing code expiry", () => {
	test("the code renews on time, with no connection attempt needed", async () => {
		const first = codes()[0];
		await until({ check: () => codes().length >= 2, label: "renewed code", timeoutMs: LIFETIME_MS * 3 });
		expect(stderr).toContain("The pairing code expired");
		expect(codes().at(-1)).not.toBe(first);
	});

	test("an expired code is told it expired; the current code pairs", async () => {
		const [expired] = codes();
		const rejected = await hello({ code: expired });
		expect(rejected.type).toBe("rejected");
		expect(String(rejected.reason)).toContain("expired");

		const welcome = await hello({ code: codes().at(-1) ?? "" });
		expect(welcome.type).toBe("welcome");
	});

	test("a code that was never issued is still called not right", async () => {
		const issued = new Set(codes());
		const wrong = ["000000", "111111", "222222"].find((code) => !issued.has(code)) ?? "333333";
		const rejected = await hello({ code: wrong });
		expect(String(rejected.reason)).toContain("not right");
	});
});
