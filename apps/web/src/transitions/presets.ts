import type { MediaTime } from "@/wasm";
import type { TransitionPreset } from "./types";

/** Half a second at 120 000 ticks per second. */
const PRESET_DEFAULT_DURATION = 60_000;

/** MediaTime is a plain integer at runtime; the brand only guards writes. */
function ticks(value: number): MediaTime {
	// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- MediaTime is a plain number at runtime.
	return value as MediaTime;
}

export const CATEGORY_ORDER = [
	"basic",
	"slide",
	"wipe",
	"zoom",
	"shape",
	"3d",
	"stylised",
] as const;

export type TransitionCategory = (typeof CATEGORY_ORDER)[number];

export const CATEGORY_LABELS: Record<TransitionCategory, string> = {
	basic: "Basic",
	slide: "Slide",
	wipe: "Wipe",
	zoom: "Zoom",
	shape: "Shape",
	"3d": "3D",
	stylised: "Stylised",
};

export interface PresetGroup {
	category: string;
	label: string;
	presets: TransitionPreset[];
}

const PARAM_KINDS = ["float", "vec2", "vec3", "vec4", "ivec2"] as const;

type ParamKind = (typeof PARAM_KINDS)[number];

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

function toParamKind(value: unknown): ParamKind | null {
	return PARAM_KINDS.find((kind) => kind === value) ?? null;
}

function toParamDefault(value: unknown): number | number[] | null {
	if (typeof value === "number") return value;
	if (!Array.isArray(value)) return null;
	const numbers = value.filter(
		(entry): entry is number => typeof entry === "number",
	);
	return numbers.length === value.length ? numbers : null;
}

function parseParam(value: unknown): TransitionPreset["params"][number] | null {
	if (!isRecord(value)) return null;

	const { name } = value;
	const kind = toParamKind(value.kind);
	const presetDefault = toParamDefault(value.default);
	if (typeof name !== "string" || !kind || presetDefault === null) return null;

	return {
		name,
		// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the editor's kind list predates the engine's vec3/ivec2; their values still pass through verbatim.
		kind: kind as TransitionPreset["params"][number]["kind"],
		default: presetDefault,
		...(typeof value.min === "number" ? { min: value.min } : {}),
		...(typeof value.max === "number" ? { max: value.max } : {}),
	};
}

function parsePreset(value: unknown): TransitionPreset | null {
	if (!isRecord(value)) return null;

	const { id, name, category } = value;
	if (
		typeof id !== "string" ||
		typeof name !== "string" ||
		typeof category !== "string"
	) {
		return null;
	}

	const params = Array.isArray(value.params)
		? value.params.flatMap((param) => {
				const parsed = parseParam(param);
				return parsed ? [parsed] : [];
			})
		: [];

	return {
		id,
		name,
		category,
		defaultDuration: ticks(PRESET_DEFAULT_DURATION),
		isOverlap: false,
		params,
	};
}

/** The engine's preset list (JSON) as the editor's own preset shape. */
export function parsePresets(json: string): TransitionPreset[] {
	let parsed: unknown;
	try {
		parsed = JSON.parse(json);
	} catch {
		return [];
	}
	if (!Array.isArray(parsed)) return [];

	const presets: TransitionPreset[] = [];
	for (const entry of parsed) {
		const preset = parsePreset(entry);
		if (preset) presets.push(preset);
	}
	return presets;
}

/**
 * Known categories first, in CATEGORY_ORDER; anything else last under its raw
 * name. Presets keep their input order inside a group.
 */
export function groupPresets(presets: TransitionPreset[]): PresetGroup[] {
	const byCategory = new Map<string, TransitionPreset[]>();
	for (const preset of presets) {
		const group = byCategory.get(preset.category);
		if (group) group.push(preset);
		else byCategory.set(preset.category, [preset]);
	}

	const groups: PresetGroup[] = [];
	for (const category of CATEGORY_ORDER) {
		const members = byCategory.get(category);
		if (!members) continue;
		groups.push({
			category,
			label: CATEGORY_LABELS[category],
			presets: members,
		});
		byCategory.delete(category);
	}
	for (const [category, members] of byCategory) {
		groups.push({ category, label: category, presets: members });
	}
	return groups;
}

interface TransitionsWasm {
	listTransitionPresets: () => string;
}

/**
 * Required rather than imported: the wasm bundle instantiates as soon as it is
 * evaluated, and this module also holds the pure helpers that tests (and the
 * panel before the tab opens) need without a GPU.
 */
function loadTransitionsWasm(): TransitionsWasm {
	// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-type-assertion -- the wasm package's typings are generated at build time.
	return require("opencut-wasm") as TransitionsWasm;
}

let cachedPresets: TransitionPreset[] | null = null;
let hasWarned = false;

/** The engine's presets, loaded once. Missing wasm or GPU is an empty list. */
export function loadTransitionPresets(): TransitionPreset[] {
	if (cachedPresets) return cachedPresets;

	try {
		cachedPresets = parsePresets(loadTransitionsWasm().listTransitionPresets());
		return cachedPresets;
	} catch (error) {
		if (!hasWarned) {
			hasWarned = true;
			console.warn("Transition presets unavailable", error);
		}
		cachedPresets = [];
		return cachedPresets;
	}
}
