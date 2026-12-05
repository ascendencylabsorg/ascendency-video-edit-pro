import type { Effect } from "@/effects/types";
import type { ParamValues } from "@/params";
import type { VisualElement } from "@/timeline";
import { BatchCommand } from "@/commands/batch-command";
import { UpdateElementsCommand } from "@/commands/timeline/element/update-elements";
import { generateUUID } from "@/utils/id";

/** A look the user saved from one clip's effect stack, so they can put it on another clip later. */
export type EffectPreset = {
	id: string;
	name: string;
	effects: Array<{ type: string; params: ParamValues }>;
};

/** The parts of `Storage` a preset list needs; a fake object in tests has only these two. */
export type PresetStorage = Pick<Storage, "getItem" | "setItem">;

const STORAGE_KEY = "vep.effect-presets.v1";
const MAX_NAME_LENGTH = 40;
const MAX_PRESETS = 30;

/**
 * `globalThis` rather than a bare `localStorage` so a server render without web storage reads
 * as an empty list instead of throwing before the try block.
 */
function defaultStorage(): PresetStorage {
	return globalThis.localStorage;
}

function isParamValues(value: unknown): value is ParamValues {
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		return false;
	}
	return Object.values(value).every(
		(item) =>
			typeof item === "number" ||
			typeof item === "string" ||
			typeof item === "boolean",
	);
}

function isPresetEffect(
	value: unknown,
): value is EffectPreset["effects"][number] {
	if (typeof value !== "object" || value === null) {
		return false;
	}
	if (!("type" in value) || !("params" in value)) {
		return false;
	}
	return typeof value.type === "string" && isParamValues(value.params);
}

function isEffectPreset(value: unknown): value is EffectPreset {
	if (typeof value !== "object" || value === null) {
		return false;
	}
	if (!("id" in value) || !("name" in value) || !("effects" in value)) {
		return false;
	}
	return (
		typeof value.id === "string" &&
		typeof value.name === "string" &&
		Array.isArray(value.effects) &&
		value.effects.every((effect) => isPresetEffect(effect))
	);
}

/**
 * Turns a clip's live effects into a preset: each effect keeps only its type and a copy of its
 * params. Instance ids, keyframes and the enabled flag stay with the clip.
 */
export function serialisePreset({
	name,
	effects,
}: {
	name: string;
	effects: Effect[];
}): EffectPreset {
	return {
		id: generateUUID(),
		name,
		effects: effects.map((effect) => ({
			type: effect.type,
			params: { ...effect.params },
		})),
	};
}

/** Trims a name to 40 characters and adds " 2", " 3", ... until it no longer clashes. */
export function uniqueName({
	name,
	existing,
}: {
	name: string;
	existing: readonly string[];
}): string {
	const baseName = name.trim().slice(0, MAX_NAME_LENGTH);
	const taken = new Set(existing);
	let candidate = baseName;
	let counter = 2;

	while (taken.has(candidate)) {
		const suffix = ` ${counter}`;
		candidate = `${baseName.slice(0, MAX_NAME_LENGTH - suffix.length)}${suffix}`;
		counter += 1;
	}

	return candidate;
}

/** Reads the saved presets; unreadable or missing data reads as an empty list. */
export function loadPresets({
	storage = defaultStorage(),
}: {
	storage?: PresetStorage;
} = {}): EffectPreset[] {
	try {
		const raw = storage.getItem(STORAGE_KEY);
		if (!raw) {
			return [];
		}
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) {
			return [];
		}
		return parsed.filter((preset) => isEffectPreset(preset));
	} catch {
		return [];
	}
}

/** Writes the presets, keeping at most 30: adding a 31st drops the oldest. Returns what was kept. */
export function savePresets({
	presets,
	storage = defaultStorage(),
}: {
	presets: EffectPreset[];
	storage?: PresetStorage;
}): EffectPreset[] {
	const kept = presets.slice(-MAX_PRESETS);
	try {
		storage.setItem(STORAGE_KEY, JSON.stringify(kept));
	} catch {
		// storage can be full or disabled; the presets still work for this session.
	}
	return kept;
}

/**
 * One batch that puts every effect in the preset onto the clip with its saved params, copying the
 * way apply-to-all adds an effect (a fresh id, params spread from the source). One undo removes
 * them all.
 */
export function buildApplyPresetCommand({
	element,
	trackId,
	preset,
}: {
	element: VisualElement;
	trackId: string;
	preset: EffectPreset;
}): BatchCommand {
	const existing = element.effects ?? [];
	const added: Effect[] = preset.effects.map((effect) => ({
		id: generateUUID(),
		type: effect.type,
		params: { ...effect.params },
		enabled: true,
	}));

	return new BatchCommand([
		new UpdateElementsCommand({
			updates: [
				{
					trackId,
					elementId: element.id,
					patch: { effects: [...existing, ...added] },
				},
			],
		}),
	]);
}
