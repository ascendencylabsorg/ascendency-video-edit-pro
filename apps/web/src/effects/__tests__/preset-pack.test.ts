/**
 * Presets leaving the device as a file and coming back in: the pack JSON has no ids, and reading a
 * pack makes fresh ids, renames clashes, and skips broken entries while refusing the wrong file.
 */
import { describe, expect, test } from "bun:test";
import {
	PRESET_PACK_KIND,
	parsePresetPack,
	presetPackFileName,
	presetPackJson,
	type EffectPreset,
} from "@/effects/presets";

function presetOf({ name }: { name: string }): EffectPreset {
	return {
		id: `preset-${name}`,
		name,
		effects: [{ type: "colour-adjust", params: { brightness: 12 } }],
	};
}

function packTextOf({ presets }: { presets: EffectPreset[] }): string {
	return presetPackJson({ presets });
}

describe("presetPackJson", () => {
	test("writes the kind, the version and two presets, with no ids in the file", () => {
		const text = packTextOf({
			presets: [presetOf({ name: "Warm" }), presetOf({ name: "Cool" })],
		});

		const pack = JSON.parse(text);
		expect(pack.kind).toBe("vep-effect-presets");
		expect(pack.version).toBe(1);
		expect(pack.presets).toHaveLength(2);
		for (const preset of pack.presets) {
			expect("id" in preset).toBe(false);
		}
	});
});

describe("parsePresetPack", () => {
	test("reads back the presets with their effects, and gives them fresh ids", () => {
		const originals = [presetOf({ name: "Warm" }), presetOf({ name: "Cool" })];
		const text = packTextOf({ presets: originals });

		const result = parsePresetPack({ text, existingNames: [] });

		if (!result.ok) throw new Error(result.error);
		expect(result.ok).toBe(true);
		expect(result.skipped).toBe(0);
		expect(result.presets.map((preset) => preset.name)).toEqual([
			"Warm",
			"Cool",
		]);
		expect(result.presets.map((preset) => preset.effects)).toEqual(
			originals.map((preset) => preset.effects),
		);
		for (const preset of result.presets) {
			expect(preset.id).not.toBe(originals[0]?.id);
			expect(preset.id).not.toBe(originals[1]?.id);
		}
	});

	test("renames clashes against the list it joins and the names before it in the file", () => {
		const text = packTextOf({
			presets: [presetOf({ name: "Warm" }), presetOf({ name: "Warm" })],
		});

		const result = parsePresetPack({ text, existingNames: ["Warm"] });

		if (!result.ok) throw new Error(result.error);
		expect(result.presets.map((preset) => preset.name)).toEqual([
			"Warm 2",
			"Warm 3",
		]);
	});

	test("skips an entry whose effects are not a list, and counts it", () => {
		const text = JSON.stringify({
			kind: PRESET_PACK_KIND,
			version: 1,
			presets: [
				{ name: "Warm", effects: [] },
				{ name: "Broken", effects: "nope" },
				{ name: "Cool", effects: [] },
			],
		});

		const result = parsePresetPack({ text, existingNames: [] });

		if (!result.ok) throw new Error(result.error);
		expect(result.presets).toHaveLength(2);
		expect(result.skipped).toBe(1);
	});

	test("refuses a file with another kind and a file that is not JSON", () => {
		const wrongKind = parsePresetPack({
			text: '{"kind":"something-else"}',
			existingNames: [],
		});
		const notJson = parsePresetPack({ text: "not json", existingNames: [] });

		expect(wrongKind).toEqual({
			ok: false,
			error: "This is not a preset file.",
		});
		expect(notJson).toEqual({
			ok: false,
			error: "This is not a preset file.",
		});
	});
});

describe("presetPackFileName", () => {
	test("is the pack name users pass around", () => {
		expect(presetPackFileName()).toBe("my-presets.vep-presets.json");
	});
});
