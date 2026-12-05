import { describe, expect, test } from "bun:test";
import { transitionsForAgent } from "@/ai/bridge/transitions";
import { AGENT_TOOLS, TOOL_DESCRIPTIONS } from "@/ai/bridge/protocol";

describe("transitions for the agent", () => {
	test("lists transitions in timeline order at the cut", () => {
		const elements = [
			{ id: "b", startTime: 1_200_000, duration: 600_000 },
			{
				id: "a",
				startTime: 0,
				duration: 1_200_000,
				transitionOut: {
					presetId: "crossfade",
					duration: 60_000,
					isOverlap: true,
				},
			},
		];
		expect(transitionsForAgent({ elements })).toEqual([
			{
				afterClipId: "a",
				presetId: "crossfade",
				atSeconds: 10,
				durationSeconds: 0.5,
				overlap: true,
			},
		]);
	});

	test("leaves the input array in its original order", () => {
		const elements = [
			{ id: "b", startTime: 1_200_000, duration: 600_000 },
			{
				id: "a",
				startTime: 0,
				duration: 1_200_000,
				transitionOut: {
					presetId: "crossfade",
					duration: 60_000,
					isOverlap: true,
				},
			},
		];
		transitionsForAgent({ elements });
		expect(elements.map((element) => element.id)).toEqual(["b", "a"]);
	});

	test("a main track without transitions lists nothing", () => {
		expect(
			transitionsForAgent({
				elements: [{ id: "a", startTime: 0, duration: 1_200_000 }],
			}),
		).toEqual([]);
	});

	test("is registered as a read-only tool", () => {
		expect(AGENT_TOOLS).toContain("list_transitions");
		expect(TOOL_DESCRIPTIONS.list_transitions).toContain("Read-only");
	});
});
