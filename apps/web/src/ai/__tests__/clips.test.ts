import { describe, expect, test } from "bun:test";
import { clipsForAgent } from "@/ai/bridge/clips";
import { AGENT_TOOLS, TOOL_DESCRIPTIONS } from "@/ai/bridge/protocol";

describe("clips for the agent", () => {
	test("lists the main track in timeline order with seconds", () => {
		const elements = [
			{ id: "b", type: "video", startTime: 600_000, duration: 120_000 },
			{ id: "a", type: "image", startTime: 0, duration: 300_000 },
		];
		expect(clipsForAgent({ elements })).toEqual([
			{ id: "a", type: "image", startSeconds: 0, durationSeconds: 2.5 },
			{ id: "b", type: "video", startSeconds: 5, durationSeconds: 1 },
		]);
	});

	test("leaves the input array in its original order", () => {
		const elements = [
			{ id: "b", type: "video", startTime: 600_000, duration: 120_000 },
			{ id: "a", type: "image", startTime: 0, duration: 300_000 },
		];
		clipsForAgent({ elements });
		expect(elements.map((element) => element.id)).toEqual(["b", "a"]);
	});

	test("an empty main track lists nothing", () => {
		expect(clipsForAgent({ elements: [] })).toEqual([]);
	});

	test("is registered as a read-only tool", () => {
		expect(AGENT_TOOLS).toContain("list_clips");
		expect(TOOL_DESCRIPTIONS.list_clips).toContain("Read-only");
	});
});
