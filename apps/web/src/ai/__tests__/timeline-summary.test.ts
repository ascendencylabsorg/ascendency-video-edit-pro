import { describe, expect, test } from "bun:test";
import { timelineSummaryForAgent } from "@/ai/bridge/timeline-summary";
import { AGENT_TOOLS, TOOL_DESCRIPTIONS } from "@/ai/bridge/protocol";

describe("timeline summary for the agent", () => {
	test("counts duration, main clips, transitions and bookmarks", () => {
		const mainElements = [
			{},
			{ transitionOut: {} },
			{ transitionOut: null },
			{ transitionOut: {} },
		];
		expect(
			timelineSummaryForAgent({
				totalTicks: 1_200_000,
				mainElements,
				bookmarkCount: 3,
			}),
		).toEqual({
			durationSeconds: 10,
			mainClipCount: 4,
			transitionCount: 2,
			bookmarkCount: 3,
		});
	});

	test("an empty timeline summarises as zeroes", () => {
		expect(
			timelineSummaryForAgent({
				totalTicks: 0,
				mainElements: [],
				bookmarkCount: 0,
			}),
		).toEqual({
			durationSeconds: 0,
			mainClipCount: 0,
			transitionCount: 0,
			bookmarkCount: 0,
		});
	});

	test("is registered as a read-only tool", () => {
		expect(AGENT_TOOLS).toContain("get_timeline_summary");
		expect(TOOL_DESCRIPTIONS.get_timeline_summary).toContain("Read-only");
	});
});
