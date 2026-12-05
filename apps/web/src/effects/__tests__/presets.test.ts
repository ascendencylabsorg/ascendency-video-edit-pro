/**
 * Saving a clip's effect stack as a preset and putting it back on a clip: the storage list, the
 * naming rules, and one batch command that adds every effect with its saved params in one undo.
 */
import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { EditorCore } from "@/core";
import {
	buildApplyPresetCommand,
	loadPresets,
	savePresets,
	serialisePreset,
	uniqueName,
	type EffectPreset,
	type PresetStorage,
} from "@/effects/presets";
import type { Effect } from "@/effects/types";
import {
	fakeEditor,
	sampleTracks,
	videoClip,
} from "@/editing/__tests__/fixtures";
import type { SceneTracks } from "@/timeline";

const spies: Array<{ mockRestore: () => void }> = [];

afterEach(() => {
	for (const spy of spies.splice(0)) spy.mockRestore();
});

/** A stand-in for `localStorage` that keeps its entries in memory. */
function fakeStorage({
	initial,
}: {
	initial?: Record<string, string>;
} = {}) {
	const entries = new Map<string, string>(Object.entries(initial ?? {}));
	const storage: PresetStorage = {
		getItem: (key) => entries.get(key) ?? null,
		// eslint-disable-next-line opencut/prefer-object-params -- mirrors the Storage.setItem(key, value) signature.
		setItem: (key, value) => {
			entries.set(key, value);
		},
	};
	return { entries, storage };
}

function presetOf({ name }: { name: string }): EffectPreset {
	return {
		id: `preset-${name}`,
		name,
		effects: [{ type: "colour-adjust", params: { brightness: 10 } }],
	};
}

function clipTracks(): SceneTracks {
	const tracks = sampleTracks();
	tracks.main.elements = [videoClip({ id: "clip", start: 0, duration: 4 })];
	return tracks;
}

function mount(): ReturnType<typeof fakeEditor> {
	const fake = fakeEditor({ tracks: clipTracks() });
	spies.push(spyOn(EditorCore, "getInstance").mockReturnValue(fake.editor));
	return fake;
}

function clipOf({ tracks }: { tracks: SceneTracks }) {
	const element = tracks.main.elements.find(
		(candidate) => candidate.id === "clip",
	);
	if (!element || element.type !== "video") {
		throw new Error("clip not found");
	}
	return element;
}

describe("serialisePreset", () => {
	test("keeps the effect type and params, and drops the instance id", () => {
		const effects: Effect[] = [
			{
				id: "effect_1",
				type: "colour-adjust",
				params: { brightness: 12, temperature: -20 },
				enabled: false,
			},
		];

		const preset = serialisePreset({ name: "Warm", effects });

		expect(preset.name).toBe("Warm");
		expect(preset.effects).toEqual([
			{ type: "colour-adjust", params: { brightness: 12, temperature: -20 } },
		]);
	});

	test("changing the clip's params afterwards leaves the preset alone", () => {
		const params = { brightness: 12 };
		const effects: Effect[] = [
			{ id: "effect_1", type: "colour-adjust", params, enabled: true },
		];

		const preset = serialisePreset({ name: "Warm", effects });
		params.brightness = 80;

		expect(preset.effects[0]?.params).toEqual({ brightness: 12 });
	});
});

describe("uniqueName", () => {
	test("appends the next free number", () => {
		expect(uniqueName({ name: "Warm", existing: [] })).toBe("Warm");
		expect(uniqueName({ name: "Warm", existing: ["Warm"] })).toBe("Warm 2");
		expect(uniqueName({ name: "Warm", existing: ["Warm", "Warm 2"] })).toBe(
			"Warm 3",
		);
	});

	test("trims and cuts to 40 characters", () => {
		expect(uniqueName({ name: "  Warm  ", existing: [] })).toBe("Warm");
		expect(uniqueName({ name: "a".repeat(60), existing: [] })).toHaveLength(40);
	});
});

describe("loadPresets and savePresets", () => {
	test("save then load returns the same presets", () => {
		const { storage } = fakeStorage();
		const presets = [presetOf({ name: "Warm" }), presetOf({ name: "Cool" })];

		savePresets({ presets, storage });

		expect(loadPresets({ storage })).toEqual(presets);
	});

	test("missing or unreadable data reads as no presets", () => {
		expect(loadPresets({ storage: fakeStorage().storage })).toEqual([]);
		expect(
			loadPresets({
				storage: fakeStorage({
					initial: { "vep.effect-presets.v1": "{not json" },
				}).storage,
			}),
		).toEqual([]);
	});

	test("a 31st preset drops the oldest", () => {
		const { storage } = fakeStorage();
		const thirty = Array.from({ length: 30 }, (_, index) =>
			presetOf({ name: `Preset ${index + 1}` }),
		);
		savePresets({ presets: thirty, storage });

		const stored = savePresets({
			presets: [...thirty, presetOf({ name: "Preset 31" })],
			storage,
		});

		expect(stored).toHaveLength(30);
		expect(stored[0]?.name).toBe("Preset 2");
		expect(stored.at(-1)?.name).toBe("Preset 31");
		expect(loadPresets({ storage })).toEqual(stored);
	});
});

describe("buildApplyPresetCommand", () => {
	test("adds every effect with its params, and one undo takes them all off", () => {
		const { editor } = mount();
		const preset: EffectPreset = {
			id: "preset_1",
			name: "Warm",
			effects: [
				{ type: "colour-adjust", params: { brightness: 12, contrast: 4 } },
				{ type: "hsl", params: { hue: 20 } },
			],
		};
		const clip = clipOf({ tracks: editor.scenes.getActiveScene().tracks });

		editor.command.execute({
			command: buildApplyPresetCommand({
				element: clip,
				trackId: "main",
				preset,
			}),
		});

		const applied = clipOf({ tracks: editor.scenes.getActiveScene().tracks });
		expect(applied.effects?.map((effect) => effect.type)).toEqual([
			"colour-adjust",
			"hsl",
		]);
		expect(applied.effects?.map((effect) => effect.params)).toEqual([
			{ brightness: 12, contrast: 4 },
			{ hue: 20 },
		]);

		editor.command.undo();

		const restored = clipOf({ tracks: editor.scenes.getActiveScene().tracks });
		expect(restored.effects ?? []).toEqual([]);
	});
});
