import { describe, expect, test } from "bun:test";
import { transitionPresetsForAgent } from "@/ai/bridge/transition-presets";
import { AGENT_TOOLS, TOOL_DESCRIPTIONS } from "@/ai/bridge/protocol";

describe("transition presets for the agent", () => {
	test("lists presets in the given order with seconds", () => {
		const presets = [
			{
				id: "fade",
				name: "Fade",
				category: "basic",
				defaultDuration: 60_000,
				isOverlap: false,
			},
			{
				id: "crossfade",
				name: "Crossfade",
				category: "basic",
				defaultDuration: 120_000,
				isOverlap: true,
			},
		];
		expect(transitionPresetsForAgent({ presets })).toEqual([
			{
				id: "fade",
				name: "Fade",
				category: "basic",
				defaultSeconds: 0.5,
				overlap: false,
			},
			{
				id: "crossfade",
				name: "Crossfade",
				category: "basic",
				defaultSeconds: 1,
				overlap: true,
			},
		]);
	});

	test("does not copy engine params", () => {
		const withParams = {
			id: "fade",
			name: "Fade",
			category: "basic",
			defaultDuration: 60_000,
			isOverlap: false,
			params: [{ name: "strength", kind: "float", default: 0.5 }],
		};
		const [preset] = transitionPresetsForAgent({ presets: [withParams] });
		expect(preset).toEqual({
			id: "fade",
			name: "Fade",
			category: "basic",
			defaultSeconds: 0.5,
			overlap: false,
		});
		expect("params" in preset).toBe(false);
	});

	test("an engine without presets lists nothing", () => {
		expect(transitionPresetsForAgent({ presets: [] })).toEqual([]);
	});

	test("is registered as a read-only tool", () => {
		expect(AGENT_TOOLS).toContain("list_transition_presets");
		expect(TOOL_DESCRIPTIONS.list_transition_presets).toContain("Read-only");
	});
});
