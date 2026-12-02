import type { LookParameters } from "@/editing/operations";
import type { GradeParameters } from "./grade";

/**
 * Original Ascendency looks. Each is an editable starting point, not a film-stock emulation: the person (or the
 * assistant) adjusts strength, exposure, temperature, tint, contrast and saturation on top of the look's own
 * character, which comes from its split toning and highlight shoulder.
 */
export interface LookDefinition {
	id: string;
	version: number;
	name: string;
	description: string;
	/** Words the built-in director recognises for this look. */
	keywords: readonly string[];
	base: GradeParameters;
}

const look = (definition: LookDefinition): LookDefinition => definition;

export const LOOKS: readonly LookDefinition[] = [
	look({
		id: "ascendency_signature",
		version: 1,
		name: "Ascendency Signature",
		description: "Clean and neutral with controlled contrast and a restrained cool accent in the shadows.",
		keywords: ["clean", "signature", "neutral", "crisp", "professional"],
		base: {
			strength: 1,
			exposure: 0,
			temperature: -0.04,
			tint: 0,
			contrast: 0.12,
			saturation: -0.04,
			shadowTint: [0.98, 1, 1.04],
			highlightTint: [1.02, 1, 0.99],
			shoulder: 0.25,
		},
	}),
	look({
		id: "warm_analogue",
		version: 1,
		name: "Warm Analogue",
		description: "Golden highlights, warm shadows and a soft roll-off, like late sun on film.",
		keywords: ["warm", "warmer", "golden", "analogue", "film", "sunset", "cosy", "nostalgic", "summer"],
		base: {
			strength: 1,
			exposure: 0.08,
			temperature: 0.3,
			tint: 0.04,
			contrast: -0.06,
			saturation: -0.06,
			shadowTint: [1.03, 1, 0.95],
			highlightTint: [1.06, 1.01, 0.88],
			shoulder: 0.5,
		},
	}),
	look({
		id: "steel_documentary",
		version: 1,
		name: "Steel Documentary",
		description: "Cool steel shadows, restrained colour and firm contrast for serious, observational stories.",
		keywords: ["cool", "cooler", "cold", "steel", "documentary", "serious", "gritty", "muted", "desaturated"],
		base: {
			strength: 1,
			exposure: 0,
			temperature: -0.22,
			tint: -0.03,
			contrast: 0.18,
			saturation: -0.25,
			shadowTint: [0.94, 1, 1.06],
			highlightTint: [1, 1, 1.02],
			shoulder: 0.35,
		},
	}),
	look({
		id: "night_pulse",
		version: 1,
		name: "Night Pulse",
		description: "Deep blue-violet shadows against warm highlights, with strong separation for night and energy.",
		keywords: ["night", "moody", "dramatic", "punchy", "energy", "club", "neon", "bold", "intense"],
		base: {
			strength: 1,
			exposure: -0.1,
			temperature: -0.08,
			tint: 0.02,
			contrast: 0.3,
			saturation: 0.18,
			shadowTint: [0.92, 0.96, 1.12],
			highlightTint: [1.08, 1, 0.94],
			shoulder: 0.2,
		},
	}),
	look({
		id: "editorial_mono",
		version: 1,
		name: "Editorial Mono",
		description: "Monochrome with deep blacks and a gentle shoulder, for spacious editorial moments.",
		keywords: ["mono", "monochrome", "black and white", "black & white", "b&w", "greyscale", "grayscale", "editorial"],
		base: {
			strength: 1,
			exposure: 0,
			temperature: 0,
			tint: 0,
			contrast: 0.25,
			saturation: -1,
			shadowTint: [1, 1, 1],
			highlightTint: [1, 1, 1],
			shoulder: 0.4,
		},
	}),
];

/** The stored form of a look reference: "warm_analogue@1". */
export function lookKey({ id, version }: { id: string; version: number }): string {
	return `${id}@${version}`;
}

export function findLookByKey(key: string): LookDefinition | undefined {
	return LOOKS.find((candidate) => lookKey(candidate) === key);
}

export function findLook({ id, version }: { id: string; version: number }): LookDefinition | undefined {
	return LOOKS.find((candidate) => candidate.id === id && candidate.version === version);
}

const clamp = ({ value, min, max }: { value: number; min: number; max: number }) => Math.min(max, Math.max(min, value));

/** The look's base character with the clip's own adjustments layered on top, bounded to safe ranges. */
export function resolveGrade({ look, adjustments }: { look: LookDefinition; adjustments: LookParameters }): GradeParameters {
	const base = look.base;
	return {
		...base,
		strength: clamp({ value: adjustments.strength ?? base.strength, min: 0, max: 1 }),
		exposure: clamp({ value: base.exposure + (adjustments.exposure ?? 0), min: -2, max: 2 }),
		temperature: clamp({ value: base.temperature + (adjustments.temperature ?? 0), min: -1, max: 1 }),
		tint: clamp({ value: base.tint + (adjustments.tint ?? 0), min: -1, max: 1 }),
		contrast: clamp({ value: base.contrast + (adjustments.contrast ?? 0), min: -0.9, max: 1 }),
		saturation: clamp({ value: base.saturation + (adjustments.saturation ?? 0), min: -1, max: 1 }),
	};
}
