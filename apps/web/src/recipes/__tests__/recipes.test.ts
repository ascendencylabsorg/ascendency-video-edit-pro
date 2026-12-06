/**
 * Recipes: the four built-in looks, the naming and parsing rules for a shared recipe file, saving
 * a clip as a recipe, and the one batch command that puts a recipe on clips in one undo.
 */
import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { BatchCommand } from "@/commands/batch-command";
import { EditorCore } from "@/core";
import {
	fakeEditor,
	sampleTracks,
	videoClip,
} from "@/editing/__tests__/fixtures";
import { effectsRegistry, registerDefaultEffects } from "@/effects";
import type { Effect } from "@/effects/types";
import { MOTION_PRESETS } from "@/motion";
import { getParamNumericRange } from "@/params";
import {
	BUILT_IN_RECIPES,
	buildApplyRecipeCommand,
	parseRecipeFile,
	recipeFileJson,
	recipeFileName,
	recipeFromClip,
	type Recipe,
} from "@/recipes/recipes";
import type { SceneTracks } from "@/timeline";

registerDefaultEffects();

const spies: Array<{ mockRestore: () => void }> = [];

afterEach(() => {
	for (const spy of spies.splice(0)) spy.mockRestore();
});

function twoClipTracks(): SceneTracks {
	const tracks = sampleTracks();
	tracks.main.elements = [
		videoClip({ id: "a", start: 0, duration: 4 }),
		videoClip({ id: "b", start: 4, duration: 4 }),
	];
	return tracks;
}

function mount({
	tracks,
}: {
	tracks: SceneTracks;
}): ReturnType<typeof fakeEditor> {
	const fake = fakeEditor({ tracks });
	spies.push(spyOn(EditorCore, "getInstance").mockReturnValue(fake.editor));
	return fake;
}

function clipOf({ tracks, id }: { tracks: SceneTracks; id: string }) {
	const element = tracks.main.elements.find((candidate) => candidate.id === id);
	if (!element) {
		throw new Error(`clip ${id} not found`);
	}
	return element;
}

function recipeWithId({ id }: { id: string }): Recipe {
	const recipe = BUILT_IN_RECIPES.find((candidate) => candidate.id === id);
	if (!recipe) {
		throw new Error(`recipe ${id} not found`);
	}
	return recipe;
}

describe("BUILT_IN_RECIPES", () => {
	test("are the four looks in order, and every value they set is real", () => {
		expect(BUILT_IN_RECIPES.map((recipe) => recipe.id)).toEqual([
			"clean-talk",
			"warm-vlog",
			"punchy-promo",
			"film-memory",
		]);

		for (const recipe of BUILT_IN_RECIPES) {
			for (const effect of recipe.effects) {
				expect(effectsRegistry.has(effect.type)).toBe(true);
				const definition = effectsRegistry.get(effect.type);

				for (const [key, value] of Object.entries(effect.params)) {
					const param = definition.params.find(
						(candidate) => candidate.key === key,
					);
					expect(param).toBeDefined();
					if (!param) continue;

					const range = getParamNumericRange({ param });
					expect(range).toBeDefined();
					expect(typeof value).toBe("number");
					if (!range || typeof value !== "number") continue;

					expect(value).toBeGreaterThanOrEqual(range.min ?? 0);
					if (range.max !== undefined) {
						expect(value).toBeLessThanOrEqual(range.max);
					}
				}
			}

			const presetIds: Array<string | undefined> = MOTION_PRESETS.map(
				(preset) => preset.id,
			);
			expect(presetIds).toContain(recipe.motionIn);
			expect(presetIds).toContain(recipe.motionOut);
		}
	});
});

describe("recipeFileName", () => {
	test("slugifies the name and adds the recipe extension", () => {
		expect(recipeFileName({ name: "Warm Vlog #2" })).toBe(
			"warm-vlog-2.vep-recipe.json",
		);
	});
});

describe("recipeFileJson and parseRecipeFile", () => {
	test("a shared file reads back with the same look and a fresh id", () => {
		const recipe = recipeWithId({ id: "warm-vlog" });

		const parsed = parseRecipeFile({
			text: recipeFileJson({ recipe }),
			existingNames: [],
		});

		expect(parsed.ok).toBe(true);
		if (!parsed.ok) return;
		expect(parsed.recipe.name).toBe(recipe.name);
		expect(parsed.recipe.effects).toEqual(recipe.effects);
		expect(parsed.recipe.motionIn).toBe(recipe.motionIn);
		expect(parsed.recipe.motionOut).toBe(recipe.motionOut);
		expect(parsed.recipe.seconds).toBe(recipe.seconds);
		expect(parsed.recipe.id).not.toBe(recipe.id);
	});

	test("drops an unknown animation and replaces an unknown length", () => {
		const text = JSON.stringify({
			kind: "vep-recipe",
			version: 1,
			recipe: {
				name: "Bad bits",
				effects: [{ type: "finishing", params: { grain: 10 } }],
				motionIn: "not-a-preset",
				seconds: 7,
			},
		});

		const parsed = parseRecipeFile({ text, existingNames: [] });

		expect(parsed.ok).toBe(true);
		if (!parsed.ok) return;
		expect(parsed.recipe.motionIn).toBeUndefined();
		expect(parsed.recipe.motionOut).toBeUndefined();
		expect(parsed.recipe.seconds).toBe(0.5);
	});

	test("rejects anything that is not a recipe file", () => {
		expect(
			parseRecipeFile({ text: '{"kind":"x"}', existingNames: [] }),
		).toEqual({ ok: false, error: "This is not a recipe file." });
		expect(parseRecipeFile({ text: "nope", existingNames: [] })).toEqual({
			ok: false,
			error: "This is not a recipe file.",
		});
	});
});

describe("recipeFromClip", () => {
	test("keeps both effects in order and copies their params", () => {
		const effects: Effect[] = [
			{
				id: "effect_1",
				type: "colour-adjust",
				params: { contrast: 12, saturation: 4 },
				enabled: true,
			},
			{ id: "effect_2", type: "hsl", params: { hue: 20 }, enabled: true },
		];
		const element = {
			...videoClip({ id: "clip", start: 0, duration: 4 }),
			effects,
		};

		const recipe = recipeFromClip({ name: "Mine", element });

		expect(recipe.name).toBe("Mine");
		expect(recipe.id).toBeTruthy();
		expect(recipe.effects.map((effect) => effect.type)).toEqual([
			"colour-adjust",
			"hsl",
		]);
		expect(recipe.effects.map((effect) => effect.params)).toEqual([
			{ contrast: 12, saturation: 4 },
			{ hue: 20 },
		]);
		expect(recipe.motionIn).toBeUndefined();
		expect(recipe.motionOut).toBeUndefined();
		expect(recipe.seconds).toBe(0.5);

		const first = recipe.effects[0];
		if (!first) throw new Error("expected an effect");
		first.params.contrast = 99;
		expect(element.effects[0]?.params).toEqual({
			contrast: 12,
			saturation: 4,
		});
	});
});

describe("buildApplyRecipeCommand", () => {
	test("adds the recipe's effects to each target and one undo takes them all off", () => {
		const { editor } = mount({ tracks: twoClipTracks() });
		const before = editor.scenes.getActiveScene().tracks;
		const beforeA = clipOf({ tracks: before, id: "a" }).effects?.length ?? 0;
		const beforeB = clipOf({ tracks: before, id: "b" }).effects?.length ?? 0;

		const command = buildApplyRecipeCommand({
			recipe: recipeWithId({ id: "clean-talk" }),
			targets: [
				{ element: clipOf({ tracks: before, id: "a" }), trackId: "main" },
				{ element: clipOf({ tracks: before, id: "b" }), trackId: "main" },
			],
			canvas: { width: 1920, height: 1080 },
		});
		expect(command).toBeInstanceOf(BatchCommand);

		editor.command.execute({ command });

		const applied = editor.scenes.getActiveScene().tracks;
		const appliedA = clipOf({ tracks: applied, id: "a" });
		const appliedB = clipOf({ tracks: applied, id: "b" });
		expect(appliedA.effects?.length ?? 0).toBe(beforeA + 2);
		expect(appliedB.effects?.length ?? 0).toBe(beforeB + 2);
		expect(appliedA.effects?.map((effect) => effect.type)).toEqual([
			"colour-adjust",
			"finishing",
		]);
		// The recipe's params sit on top of the effect's own defaults.
		expect(appliedA.effects?.[0]?.params.contrast).toBe(10);
		expect(appliedA.effects?.[0]?.params.saturation).toBe(8);
		expect(appliedA.effects?.[0]?.params.hue).toBe(0);

		editor.command.undo();

		const restored = editor.scenes.getActiveScene().tracks;
		expect(clipOf({ tracks: restored, id: "a" }).effects ?? []).toEqual([]);
		expect(clipOf({ tracks: restored, id: "b" }).effects ?? []).toEqual([]);
	});
});
