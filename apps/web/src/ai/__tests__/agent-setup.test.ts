import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { AGENT_CONNECT_PROMPT, AGENT_SETUP_COMMANDS } from "../components/agent-setup";
import {
	BLOCKED_BY_BROWSER_MESSAGE,
	NOT_REACHED_MESSAGE,
	connectionFailureMessage,
	localNetworkPermission,
} from "../bridge/connection-help";

/**
 * "Connect an agent" shipped with no instructions (Chris, 2 Dec 2026: "It's got no instructions at all"), and a browser
 * that blocks local network access looked the same as a companion that isn't running. These tests keep the steps
 * correct and in step with the README, and keep the failure message naming the real cause.
 */
const repo = join(import.meta.dir, "../../../../..");

describe("agent setup steps", () => {
	test("the commands point at the companion that exists in this repository", () => {
		expect(existsSync(join(repo, "packages/companion/src/main.ts"))).toBe(true);
		for (const command of [AGENT_SETUP_COMMANDS.claudeCode, AGENT_SETUP_COMMANDS.codex]) {
			expect(command).toContain('"$PWD/packages/companion/src/main.ts"');
			expect(command).toContain("ascendency-editor --");
		}
	});

	test("Claude Code gets the companion in every folder, not only the one it was added from", () => {
		expect(AGENT_SETUP_COMMANDS.claudeCode).toStartWith("claude mcp add --scope user ");
		expect(AGENT_SETUP_COMMANDS.codex).toStartWith("codex mcp add ");
	});

	test("the README shows exactly the commands the editor shows", () => {
		const readme = readFileSync(join(repo, "README.md"), "utf8");
		for (const command of Object.values(AGENT_SETUP_COMMANDS)) expect(readme).toContain(command);
		expect(readme).toContain(AGENT_CONNECT_PROMPT);
	});
});

describe("when the editor cannot reach the companion", () => {
	const originalPermissions = Object.getOwnPropertyDescriptor(navigator, "permissions");
	afterEach(() => {
		if (originalPermissions) Object.defineProperty(navigator, "permissions", originalPermissions);
	});
	const fakePermissions = (query: () => Promise<{ state: string }>) =>
		Object.defineProperty(navigator, "permissions", { value: { query }, configurable: true });

	test("a blocked browser permission is named as the cause, with how to allow it", () => {
		expect(connectionFailureMessage({ permission: "denied" })).toBe(BLOCKED_BY_BROWSER_MESSAGE);
		expect(BLOCKED_BY_BROWSER_MESSAGE).toContain("Local network access");
	});

	test("otherwise the message points at the agent session and the code, and mentions Allow", () => {
		for (const permission of ["granted", "prompt", "unknown"] as const) {
			expect(connectionFailureMessage({ permission })).toBe(NOT_REACHED_MESSAGE);
		}
		expect(NOT_REACHED_MESSAGE).toContain("step 3");
		expect(NOT_REACHED_MESSAGE).toContain("Allow");
	});

	test("the browser's permission state is read, and an unsupported query counts as unknown", async () => {
		fakePermissions(async () => ({ state: "denied" }));
		expect(await localNetworkPermission()).toBe("denied");
		fakePermissions(async () => {
			throw new TypeError("'local-network-access' is not a valid enum value");
		});
		expect(await localNetworkPermission()).toBe("unknown");
	});
});
