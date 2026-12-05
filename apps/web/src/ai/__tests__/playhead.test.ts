import { describe, expect, test } from "bun:test";
import { playheadForAgent } from "@/ai/bridge/playhead";
import { AGENT_TOOLS, TOOL_DESCRIPTIONS } from "@/ai/bridge/protocol";

describe("playhead for the agent", () => {
	test("converts ticks to seconds", () => {
		expect(
			playheadForAgent({ currentTicks: 300_000, totalTicks: 1_200_000 }),
		).toEqual({ seconds: 2.5, durationSeconds: 10 });
	});

	test("an empty timeline reads zero", () => {
		expect(playheadForAgent({ currentTicks: 0, totalTicks: 0 })).toEqual({
			seconds: 0,
			durationSeconds: 0,
		});
	});

	test("rounds to the millisecond", () => {
		expect(playheadForAgent({ currentTicks: 1, totalTicks: 1 }).seconds).toBe(
			0,
		);
	});

	test("is registered last as a read-only tool", () => {
		expect(AGENT_TOOLS[AGENT_TOOLS.length - 1]).toBe("get_playhead");
		expect(TOOL_DESCRIPTIONS.get_playhead).toContain("Read-only");
	});
});
