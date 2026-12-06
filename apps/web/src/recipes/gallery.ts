import type { Recipe } from "@/recipes/recipes";

/**
 * The shelf the built-in looks are browsed on: the same recipe shape the app already applies,
 * with the category it is filed under. No server: the whole gallery ships inside the app.
 */
export type RecipeCategoryId =
	"talking" | "vlog" | "product" | "cinematic" | "social" | "retro";

export type RecipeCategory = {
	id: RecipeCategoryId;
	label: string;
};

export const RECIPE_CATEGORIES: readonly RecipeCategory[] = [
	{ id: "talking", label: "Talking head" },
	{ id: "vlog", label: "Vlog" },
	{ id: "product", label: "Product" },
	{ id: "cinematic", label: "Cinematic" },
	{ id: "social", label: "Social" },
	{ id: "retro", label: "Retro" },
];

export type GalleryRecipe = Recipe & { category: RecipeCategoryId };

/** Twelve looks, two per category, each only using effects and values the app already knows. */
export const GALLERY_RECIPES: readonly GalleryRecipe[] = [
	{
		id: "soft-studio",
		name: "Soft studio",
		category: "talking",
		effects: [
			{
				type: "colour-adjust",
				params: { contrast: 8, brightness: 5, shadow: 6 },
			},
			{ type: "finishing", params: { sharpen: 15, vignette: 10 } },
		],
		motionIn: "fade",
		motionOut: "fade",
		seconds: 0.3,
	},
	{
		id: "clean-interviewer",
		name: "Clean interviewer",
		category: "talking",
		effects: [
			{ type: "denoise", params: { strength: 25 } },
			{ type: "colour-adjust", params: { saturation: 6, highlight: -8 } },
		],
		motionIn: "fade-up",
		motionOut: "fade",
		seconds: 0.5,
	},
	{
		id: "punchy-vlog",
		name: "Punchy vlog",
		category: "vlog",
		effects: [
			{
				type: "colour-adjust",
				params: { contrast: 18, saturation: 16, temperature: 8 },
			},
			{ type: "finishing", params: { sharpen: 28, vignette: 12 } },
		],
		motionIn: "pop",
		motionOut: "zoom-out",
		seconds: 0.5,
	},
	{
		id: "warm-handheld",
		name: "Warm handheld",
		category: "vlog",
		effects: [
			{
				type: "cinematic-look",
				params: { look: "warm_analogue@1", strength: 0.7 },
			},
			{ type: "finishing", params: { grain: 12 } },
		],
		motionIn: "slide-up",
		motionOut: "fade",
		seconds: 0.5,
	},
	{
		id: "clean-product",
		name: "Clean product",
		category: "product",
		effects: [
			{
				type: "colour-adjust",
				params: { brightness: 10, contrast: 12, shine: 15 },
			},
			{ type: "finishing", params: { sharpen: 22 } },
		],
		motionIn: "zoom",
		motionOut: "zoom-out",
		seconds: 0.5,
	},
	{
		id: "studio-crisp",
		name: "Studio crisp",
		category: "product",
		effects: [
			{ type: "denoise", params: { strength: 20 } },
			{ type: "curves", params: { preset: "soft-contrast", highlights: 8 } },
			{ type: "finishing", params: { sharpen: 30 } },
		],
		motionIn: "fade",
		motionOut: "fade",
		seconds: 0.3,
	},
	{
		id: "teal-and-orange",
		name: "Teal and orange",
		category: "cinematic",
		effects: [
			{
				type: "cinematic-look",
				params: { look: "teal_orange@1", strength: 0.8, contrast: 0.2 },
			},
		],
		motionIn: "fade-zoom",
		motionOut: "fade",
		seconds: 1,
	},
	{
		id: "night-mood",
		name: "Night mood",
		category: "cinematic",
		effects: [
			{
				type: "cinematic-look",
				params: { look: "night_pulse@1", strength: 0.75, exposure: -0.2 },
			},
			{ type: "finishing", params: { vignette: 18 } },
		],
		motionIn: "fade",
		motionOut: "fade",
		seconds: 1.5,
	},
	{
		id: "bright-reel",
		name: "Bright reel",
		category: "social",
		effects: [
			{
				type: "colour-adjust",
				params: { saturation: 12, brightness: 8, contrast: 10 },
			},
			{ type: "finishing", params: { sharpen: 20 } },
		],
		motionIn: "pop",
		motionOut: "pop",
		seconds: 0.3,
	},
	{
		id: "clean-reel",
		name: "Clean reel",
		category: "social",
		effects: [
			{ type: "curves", params: { preset: "lighten", midtones: 6 } },
			{ type: "colour-adjust", params: { saturation: 5 } },
		],
		motionIn: "slide-zoom",
		motionOut: "fade",
		seconds: 0.3,
	},
	{
		id: "old-film",
		name: "Old film",
		category: "retro",
		effects: [
			{ type: "finishing", params: { grain: 35, fade: 20, vignette: 22 } },
			{ type: "colour-adjust", params: { saturation: -18, temperature: 10 } },
		],
		motionIn: "fade",
		motionOut: "fade",
		seconds: 1,
	},
	{
		id: "super-8",
		name: "Super 8",
		category: "retro",
		effects: [
			{ type: "curves", params: { preset: "fade" } },
			{ type: "finishing", params: { grain: 40, vignette: 30 } },
			{ type: "hsl", params: { redSaturation: 20, orangeSaturation: 15 } },
		],
		motionIn: "fade",
		motionOut: "fade",
		seconds: 1,
	},
];

/** The gallery recipes in one category (all when null) whose name contains the search text. */
export function filterGallery({
	recipes,
	categoryId,
	search,
}: {
	recipes: readonly GalleryRecipe[];
	categoryId: RecipeCategoryId | null;
	search: string;
}): GalleryRecipe[] {
	const query = search.trim().toLowerCase();
	return recipes.filter(
		(recipe) =>
			(categoryId === null || recipe.category === categoryId) &&
			(query.length === 0 || recipe.name.toLowerCase().includes(query)),
	);
}
