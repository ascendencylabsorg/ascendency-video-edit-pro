/**
 * The gallery: twelve looks filed under six categories, every value a real effect parameter inside
 * its own range, filtering by category and search, and the same batch command the recipes use.
 */
import { describe, expect, test } from "bun:test";
import { BatchCommand } from "@/commands/batch-command";
import { videoClip } from "@/editing/__tests__/fixtures";
import { effectsRegistry, registerDefaultEffects } from "@/effects";
import { MOTION_PRESETS } from "@/motion";
import { getParamNumericRange } from "@/params";
import {
	filterGallery,
	GALLERY_RECIPES,
	RECIPE_CATEGORIES,
} from "@/recipes/gallery";
import { BUILT_IN_RECIPES, buildApplyRecipeCommand } from "@/recipes/recipes";

registerDefaultEffects();

describe("GALLERY_RECIPES", () => {
	test("is twelve looks, two in each of the six categories, with unique ids and names", () => {
		expect(RECIPE_CATEGORIES.map((category) => category.id)).toEqual([
			"talking",
			"vlog",
			"product",
			"cinematic",
			"social",
			"retro",
		]);
		expect(GALLERY_RECIPES).toHaveLength(12);

		for (const category of RECIPE_CATEGORIES) {
			const inCategory = GALLERY_RECIPES.filter(
				(recipe) => recipe.category === category.id,
			);
			expect(inCategory).toHaveLength(2);
		}

		const ids = GALLERY_RECIPES.map((recipe) => recipe.id);
		const builtInIds = BUILT_IN_RECIPES.map((recipe) => recipe.id);
		expect(new Set([...ids, ...builtInIds]).size).toBe(
			ids.length + builtInIds.length,
		);

		const names = GALLERY_RECIPES.map((recipe) => recipe.name);
		expect(names.every((name) => name.trim().length > 0)).toBe(true);
		expect(new Set(names).size).toBe(names.length);
	});

	test("only uses registered effects, real values inside each parameter's range, and known animations", () => {
		const presetIds = MOTION_PRESETS.map((preset) => preset.id);

		for (const recipe of GALLERY_RECIPES) {
			for (const effect of recipe.effects) {
				expect(effectsRegistry.has(effect.type)).toBe(true);
				const definition = effectsRegistry.get(effect.type);

				for (const [key, value] of Object.entries(effect.params)) {
					const param = definition.params.find(
						(candidate) => candidate.key === key,
					);
					expect(param).toBeDefined();
					if (!param || param.type !== "number") continue;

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

			if (recipe.motionIn) {
				expect(presetIds).toContain(recipe.motionIn);
			}
			if (recipe.motionOut) {
				expect(presetIds).toContain(recipe.motionOut);
			}
			expect(recipe.seconds).toBeGreaterThanOrEqual(0.1);
			expect(recipe.seconds).toBeLessThanOrEqual(2);
		}
	});
});

describe("filterGallery", () => {
	test("picks a category, or all of them when there is none", () => {
		expect(
			filterGallery({
				recipes: GALLERY_RECIPES,
				categoryId: "retro",
				search: "",
			}),
		).toHaveLength(2);
		expect(
			filterGallery({ recipes: GALLERY_RECIPES, categoryId: null, search: "" }),
		).toHaveLength(12);
	});

	test("matches the name, trimmed and case-insensitive, and ignores the category", () => {
		expect(
			filterGallery({
				recipes: GALLERY_RECIPES,
				categoryId: null,
				search: "  OLD ",
			}).map((recipe) => recipe.name),
		).toEqual(["Old film"]);
		expect(
			filterGallery({
				recipes: GALLERY_RECIPES,
				categoryId: null,
				search: "zzz",
			}),
		).toHaveLength(0);
	});

	test("combines the category with the search text", () => {
		expect(
			filterGallery({
				recipes: GALLERY_RECIPES,
				categoryId: "retro",
				search: "old",
			}).map((recipe) => recipe.id),
		).toEqual(["old-film"]);
		expect(
			filterGallery({
				recipes: GALLERY_RECIPES,
				categoryId: "vlog",
				search: "old",
			}),
		).toHaveLength(0);
	});
});

describe("buildApplyRecipeCommand and the gallery", () => {
	test("accepts every gallery look without throwing", () => {
		const element = videoClip({ id: "clip", start: 0, duration: 4 });

		for (const recipe of GALLERY_RECIPES) {
			const command = buildApplyRecipeCommand({
				recipe,
				targets: [{ element, trackId: "main" }],
				canvas: { width: 1920, height: 1080 },
			});
			expect(command).toBeInstanceOf(BatchCommand);
		}
	});
});
