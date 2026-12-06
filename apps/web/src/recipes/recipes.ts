import type { ParamValues } from "@/params";
import type { VisualElement } from "@/timeline";
import type { Effect } from "@/effects/types";
import {
	MOTION_LENGTH_SECONDS,
	MOTION_PRESETS,
	type MotionPresetId,
	motionTicksForLength,
	planMotion,
} from "@/motion";
import { restingValuesOf } from "@/motion/resting-values";
import { BatchCommand } from "@/commands/batch-command";
import { ApplyMotionCommand } from "@/commands/timeline/element/apply-motion";
import { UpdateElementsCommand } from "@/commands/timeline/element/update-elements";
import { buildDefaultEffectInstance } from "@/effects";
import { type PresetStorage, uniqueName } from "@/effects/presets";
import { generateUUID } from "@/utils/id";

/**
 * A look plus an ordered list of edit commands: the effects to stack on a clip and the in/out
 * animation that comes with them, saved as one open file the way Kdenlive keeps a preset.
 */
export type Recipe = {
	id: string;
	name: string;
	effects: Array<{ type: string; params: ParamValues }>;
	motionIn?: MotionPresetId;
	motionOut?: MotionPresetId;
	seconds: number;
};

const STORAGE_KEY = "vep.recipes.v1";
const MAX_RECIPES = 20;
const DEFAULT_RECIPE_SECONDS = 0.5;
const RECIPE_FILE_KIND = "vep-recipe";
const RECIPE_FILE_VERSION = 1;
const FILE_EXTENSION = ".vep-recipe.json";

const INVALID_RECIPE_FILE = {
	ok: false,
	error: "This is not a recipe file.",
} as const;

/** The four looks that ship with the app, applied as recipes rather than copied clips. */
export const BUILT_IN_RECIPES: readonly Recipe[] = [
	{
		id: "clean-talk",
		name: "Clean talking head",
		effects: [
			{ type: "colour-adjust", params: { contrast: 10, saturation: 8 } },
			{ type: "finishing", params: { sharpen: 20 } },
		],
		motionIn: "fade",
		motionOut: "fade",
		seconds: 0.3,
	},
	{
		id: "warm-vlog",
		name: "Warm vlog",
		effects: [
			{
				type: "colour-adjust",
				params: { temperature: 15, saturation: 10, shadow: 5 },
			},
			{ type: "finishing", params: { vignette: 15 } },
		],
		motionIn: "fade-up",
		motionOut: "fade",
		seconds: 0.5,
	},
	{
		id: "punchy-promo",
		name: "Punchy promo",
		effects: [
			{
				type: "colour-adjust",
				params: { contrast: 20, saturation: 15, shine: 10 },
			},
			{ type: "finishing", params: { sharpen: 30 } },
		],
		motionIn: "pop",
		motionOut: "zoom-out",
		seconds: 0.5,
	},
	{
		id: "film-memory",
		name: "Film memory",
		effects: [
			{
				type: "colour-adjust",
				params: { saturation: -15, temperature: 8, contrast: -5 },
			},
			{
				type: "finishing",
				params: { fade: 25, grain: 30, vignette: 20 },
			},
		],
		motionIn: "fade-zoom",
		motionOut: "fade",
		seconds: 1,
	},
];

/**
 * `globalThis` rather than a bare `localStorage` so a server render without web storage reads
 * as an empty list instead of throwing before the try block.
 */
function defaultStorage(): PresetStorage {
	return globalThis.localStorage;
}

/** Rebuilds a param bag, keeping it only when every value is a number, string or boolean. */
function paramValuesFromUnknown({
	value,
}: {
	value: unknown;
}): ParamValues | null {
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		return null;
	}
	const params: ParamValues = {};
	for (const [key, item] of Object.entries(value)) {
		if (
			typeof item !== "number" &&
			typeof item !== "string" &&
			typeof item !== "boolean"
		) {
			return null;
		}
		params[key] = item;
	}
	return params;
}

/** Reads one effect out of stored or file data, or null when its shape is not an effect. */
function recipeEffectFromUnknown({
	value,
}: {
	value: unknown;
}): Recipe["effects"][number] | null {
	if (typeof value !== "object" || value === null) {
		return null;
	}
	if (!("type" in value) || !("params" in value)) {
		return null;
	}
	if (typeof value.type !== "string") {
		return null;
	}
	const params = paramValuesFromUnknown({ value: value.params });
	if (!params) {
		return null;
	}
	return { type: value.type, params };
}

/** Reads an effect list, or null when any entry is not an effect. */
function recipeEffectsFromUnknown({
	value,
}: {
	value: unknown;
}): Recipe["effects"] | null {
	if (!Array.isArray(value)) {
		return null;
	}
	const effects: Recipe["effects"] = [];
	for (const item of value) {
		const effect = recipeEffectFromUnknown({ value: item });
		if (!effect) {
			return null;
		}
		effects.push(effect);
	}
	return effects;
}

/** Keeps only the ids the animation picker offers; anything else reads as "no animation". */
function motionPresetIdFromUnknown({
	value,
}: {
	value: unknown;
}): MotionPresetId | undefined {
	if (typeof value !== "string") {
		return undefined;
	}
	return MOTION_PRESETS.find((preset) => preset.id === value)?.id;
}

/** Reads one saved recipe back, or null when its shape is not a recipe. */
function recipeFromStored({ value }: { value: unknown }): Recipe | null {
	if (typeof value !== "object" || value === null) {
		return null;
	}
	if (
		!("id" in value) ||
		!("name" in value) ||
		!("effects" in value) ||
		!("seconds" in value)
	) {
		return null;
	}
	if (
		typeof value.id !== "string" ||
		typeof value.name !== "string" ||
		typeof value.seconds !== "number"
	) {
		return null;
	}
	const effects = recipeEffectsFromUnknown({ value: value.effects });
	if (!effects) {
		return null;
	}
	return {
		id: value.id,
		name: value.name,
		effects,
		motionIn:
			"motionIn" in value
				? motionPresetIdFromUnknown({ value: value.motionIn })
				: undefined,
		motionOut:
			"motionOut" in value
				? motionPresetIdFromUnknown({ value: value.motionOut })
				: undefined,
		seconds: value.seconds,
	};
}

/** Keeps only the length choices the animation picker offers; anything else reads as the default. */
function recipeSeconds({ seconds }: { seconds: unknown }): number {
	if (
		typeof seconds !== "number" ||
		!MOTION_LENGTH_SECONDS.some((length) => length === seconds)
	) {
		return DEFAULT_RECIPE_SECONDS;
	}
	return seconds;
}

/** Turns a clip's live effects into a recipe: type and a copy of params, no animation. */
export function recipeFromClip({
	name,
	element,
}: {
	name: string;
	element: VisualElement;
}): Recipe {
	return {
		id: generateUUID(),
		name,
		effects: (element.effects ?? []).map((effect) => ({
			type: effect.type,
			params: { ...effect.params },
		})),
		seconds: DEFAULT_RECIPE_SECONDS,
	};
}

/** Reads the saved recipes; unreadable or missing data reads as an empty list. */
export function loadRecipes({
	storage = defaultStorage(),
}: {
	storage?: PresetStorage;
} = {}): Recipe[] {
	try {
		const raw = storage.getItem(STORAGE_KEY);
		if (!raw) {
			return [];
		}
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) {
			return [];
		}
		const recipes: Recipe[] = [];
		for (const stored of parsed) {
			const recipe = recipeFromStored({ value: stored });
			if (recipe) {
				recipes.push(recipe);
			}
		}
		return recipes;
	} catch {
		return [];
	}
}

/** Writes the recipes, keeping at most 20: adding a 21st drops the oldest. Returns what was kept. */
export function saveRecipes({
	recipes,
	storage = defaultStorage(),
}: {
	recipes: Recipe[];
	storage?: PresetStorage;
}): Recipe[] {
	const kept = recipes.slice(-MAX_RECIPES);
	try {
		storage.setItem(STORAGE_KEY, JSON.stringify(kept));
	} catch {
		// storage can be full or disabled; the recipes still work for this session.
	}
	return kept;
}

/** The open-file shape a recipe is shared as: kind, version, and the recipe without its id. */
export function recipeFileJson({ recipe }: { recipe: Recipe }): string {
	return JSON.stringify({
		kind: RECIPE_FILE_KIND,
		version: RECIPE_FILE_VERSION,
		recipe: {
			name: recipe.name,
			effects: recipe.effects.map((effect) => ({
				type: effect.type,
				params: { ...effect.params },
			})),
			motionIn: recipe.motionIn,
			motionOut: recipe.motionOut,
			seconds: recipe.seconds,
		},
	});
}

/** "Warm Vlog #2" becomes "warm-vlog-2.vep-recipe.json". */
export function recipeFileName({ name }: { name: string }): string {
	const slug = name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
	return `${slug}${FILE_EXTENSION}`;
}

/**
 * Reads a recipe file back: unknown animation ids are dropped, an unknown length becomes 0.5 s,
 * and the recipe gets a fresh id and a name that does not clash with the ones already saved.
 */
export function parseRecipeFile({
	text,
	existingNames,
}: {
	text: string;
	existingNames: readonly string[];
}): { ok: true; recipe: Recipe } | { ok: false; error: string } {
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return INVALID_RECIPE_FILE;
	}
	if (
		typeof parsed !== "object" ||
		parsed === null ||
		!("kind" in parsed) ||
		parsed.kind !== RECIPE_FILE_KIND ||
		!("recipe" in parsed)
	) {
		return INVALID_RECIPE_FILE;
	}
	const file = parsed.recipe;
	if (
		typeof file !== "object" ||
		file === null ||
		!("name" in file) ||
		typeof file.name !== "string" ||
		!("effects" in file)
	) {
		return INVALID_RECIPE_FILE;
	}
	const effects = recipeEffectsFromUnknown({ value: file.effects });
	if (!effects) {
		return INVALID_RECIPE_FILE;
	}

	const motionIn =
		"motionIn" in file
			? motionPresetIdFromUnknown({ value: file.motionIn })
			: undefined;
	const motionOut =
		"motionOut" in file
			? motionPresetIdFromUnknown({ value: file.motionOut })
			: undefined;

	return {
		ok: true,
		recipe: {
			id: generateUUID(),
			name: uniqueName({ name: file.name, existing: existingNames }),
			effects,
			motionIn,
			motionOut,
			seconds: recipeSeconds({
				seconds: "seconds" in file ? file.seconds : undefined,
			}),
		},
	};
}

/**
 * One batch that, for every target, adds the recipe's effects on top of the ones the clip
 * already has (a fresh id and the effect's own defaults with the recipe's params over), then
 * writes the In and Out animations. One undo removes everything.
 */
export function buildApplyRecipeCommand({
	recipe,
	targets,
	canvas,
}: {
	recipe: Recipe;
	targets: Array<{ element: VisualElement; trackId: string }>;
	canvas: { width: number; height: number };
}): BatchCommand {
	const updates: Array<{
		trackId: string;
		elementId: string;
		patch: { effects: Effect[] };
	}> = [];
	const motionCommands: ApplyMotionCommand[] = [];
	const motionTicks = motionTicksForLength({ seconds: recipe.seconds });

	for (const target of targets) {
		const added = recipe.effects.map((effect) => {
			const instance = buildDefaultEffectInstance({
				effectType: effect.type,
			});
			return {
				...instance,
				params: { ...instance.params, ...effect.params },
			};
		});
		updates.push({
			trackId: target.trackId,
			elementId: target.element.id,
			patch: {
				effects: [...(target.element.effects ?? []), ...added],
			},
		});

		const resting = restingValuesOf({ params: target.element.params });
		for (const phase of ["in", "out"] as const) {
			const presetId = phase === "in" ? recipe.motionIn : recipe.motionOut;
			if (!presetId) continue;

			motionCommands.push(
				new ApplyMotionCommand({
					trackId: target.trackId,
					elementId: target.element.id,
					plans: planMotion({
						presetId,
						phase,
						elementDuration: target.element.duration,
						motionTicks,
						resting,
						canvas,
					}),
					phase,
				}),
			);
		}
	}

	return new BatchCommand([
		new UpdateElementsCommand({ updates }),
		...motionCommands,
	]);
}
