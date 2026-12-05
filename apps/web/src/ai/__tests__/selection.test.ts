import { describe, expect, test } from "bun:test";
import { selectionForAgent } from "@/ai/bridge/selection";
import { AGENT_TOOLS, TOOL_DESCRIPTIONS } from "@/ai/bridge/protocol";

describe("selection for the agent", () => {
	test("lists the selected clips in selection order", () => {
		const refs = [
			{ trackId: "t1", elementId: "a" },
			{ trackId: "t2", elementId: "b" },
		];
		expect(selectionForAgent({ refs })).toEqual({
			count: 2,
			clips: [
				{ trackId: "t1", elementId: "a" },
				{ trackId: "t2", elementId: "b" },
			],
		});
	});

	test("returns fresh clip objects, never the selection's own", () => {
		const refs = [
			{ trackId: "t1", elementId: "a" },
			{ trackId: "t2", elementId: "b" },
		];
		const { clips } = selectionForAgent({ refs });
		expect(clips[0]).not.toBe(refs[0]);
		expect(clips[1]).not.toBe(refs[1]);
	});

	test("counts a clip selected twice once, at its first position", () => {
		const refs = [
			{ trackId: "t1", elementId: "a" },
			{ trackId: "t2", elementId: "b" },
			{ trackId: "t1", elementId: "a" },
		];
		expect(selectionForAgent({ refs })).toEqual({
			count: 2,
			clips: [
				{ trackId: "t1", elementId: "a" },
				{ trackId: "t2", elementId: "b" },
			],
		});
	});

	test("keeps the same element id on two different tracks", () => {
		const refs = [
			{ trackId: "t1", elementId: "a" },
			{ trackId: "t2", elementId: "a" },
		];
		expect(selectionForAgent({ refs })).toEqual({
			count: 2,
			clips: [
				{ trackId: "t1", elementId: "a" },
				{ trackId: "t2", elementId: "a" },
			],
		});
	});

	test("an empty selection reads zero", () => {
		expect(selectionForAgent({ refs: [] })).toEqual({ count: 0, clips: [] });
	});

	test("is registered as a read-only tool", () => {
		expect(AGENT_TOOLS).toContain("get_selection");
		expect(TOOL_DESCRIPTIONS.get_selection).toContain("Read-only");
	});
});
