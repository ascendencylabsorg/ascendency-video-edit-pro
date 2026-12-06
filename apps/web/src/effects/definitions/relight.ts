import type { EffectDefinition } from "@/effects/types";
import type { ParamValues } from "@/params";

/**
 * Relight: 2D relighting from a person mask, the approach used by open-source
 * portrait relight demos — blur the mask, treat its gradient as a pseudo
 * surface normal, then shade Lambertian light from a chosen direction onto the
 * subject only. No new model: the mask is the MediaPipe selfie-segmentation
 * output already used by background separation (Google MediaPipe, Apache-2.0;
 * ONNX conversion by the ONNX Community — see
 * apps/web/src/services/segmentation/person-segmentation.ts). Product
 * behaviour mirrors CapCut's "Relight" effect; no third-party code was copied.
 */
export const RELIGHT_EFFECT_TYPE = "relight";

export interface RelightParameters {
	/** Light direction in degrees: 0 = right, 270 = above, 90 = below. */
	angle: number;
	strength: number;
	softness: number;
	/** Negative is cooler (more blue), positive warmer (more red). */
	warmth: number;
	/** Subject exposure in stops; leaves the background alone. */
	ambient: number;
	/** Rim mode weights the light by 1 - |N.z|, so only edges facing away glow. */
	rim: boolean;
}

export const DEFAULT_RELIGHT_PARAMETERS: RelightParameters = {
	angle: 315,
	strength: 0.5,
	softness: 0.5,
	warmth: 0,
	ambient: 0,
	rim: false,
};

type NumericRelightKey =
	"angle" | "strength" | "softness" | "warmth" | "ambient";

/** Imported projects and animated values use the same finite, bounded render parameters. */
export function resolveRelightParameters({
	params,
}: {
	params: ParamValues;
}): RelightParameters {
	const value = ({
		key,
		min = 0,
		max = 1,
	}: {
		key: NumericRelightKey;
		min?: number;
		max?: number;
	}): number => {
		const input = params[key];
		const numeric =
			typeof input === "number" && Number.isFinite(input)
				? input
				: DEFAULT_RELIGHT_PARAMETERS[key];
		return Math.max(min, Math.min(max, numeric));
	};
	return {
		angle: value({ key: "angle", max: 360 }),
		strength: value({ key: "strength" }),
		softness: value({ key: "softness" }),
		warmth: value({ key: "warmth", min: -1 }),
		ambient: value({ key: "ambient", min: -1 }),
		rim: params.rim === true,
	};
}

export type RelightPresetKey =
	"natural" | "studio" | "side" | "back" | "warm" | "cool";

/** Preset order for the tiles in the effect panel. */
export const RELIGHT_PRESET_KEYS: RelightPresetKey[] = [
	"natural",
	"studio",
	"side",
	"back",
	"warm",
	"cool",
];

/** One-click starting points. */
export const RELIGHT_PRESETS: Record<
	RelightPresetKey,
	Partial<RelightParameters>
> = {
	natural: { angle: 315, strength: 0.35, softness: 0.7, warmth: 0.1 },
	studio: { angle: 270, strength: 0.6, softness: 0.5, warmth: 0 },
	side: { angle: 180, strength: 0.75, softness: 0.35, warmth: 0 },
	back: { angle: 90, strength: 0.7, softness: 0.3, warmth: 0, rim: true },
	warm: { angle: 315, strength: 0.5, softness: 0.6, warmth: 0.6 },
	cool: { angle: 315, strength: 0.5, softness: 0.6, warmth: -0.6 },
};

/** A preset's parameter patch, always clearing rim so the previous preset cannot leak. */
export function relightPresetParams({
	preset,
}: {
	preset: RelightPresetKey;
}): Partial<RelightParameters> {
	return { rim: false, ...RELIGHT_PRESETS[preset] };
}

/**
 * The complete parameters a preset produces, so one click writes every value at once and
 * the effect panel can commit them as a single undo step.
 */
export function mergeRelightPreset({
	params,
	preset,
}: {
	params: ParamValues;
	preset: RelightPresetKey;
}): ParamValues {
	return { ...params, ...relightPresetParams({ preset }) };
}

export const relightEffectDefinition: EffectDefinition = {
	type: RELIGHT_EFFECT_TYPE,
	name: "Relight",
	keywords: [
		"relight",
		"relighting",
		"light",
		"portrait",
		"person",
		"rim",
		"shading",
	],
	params: [
		{
			key: "angle",
			label: "Light angle",
			type: "number",
			default: 315,
			min: 0,
			max: 360,
			step: 1,
		},
		{
			key: "strength",
			label: "Strength",
			type: "number",
			default: 0.5,
			min: 0,
			max: 1,
			step: 0.01,
		},
		{
			key: "softness",
			label: "Softness",
			type: "number",
			default: 0.5,
			min: 0,
			max: 1,
			step: 0.01,
		},
		{
			key: "warmth",
			label: "Warmth",
			type: "number",
			default: 0,
			min: -1,
			max: 1,
			step: 0.01,
		},
		{
			key: "ambient",
			label: "Subject exposure",
			type: "number",
			default: 0,
			min: -1,
			max: 1,
			step: 0.01,
		},
	],
	// Person masks are applied to video sources in the shared canvas stage before the WASM compositor.
	renderer: { passes: [] },
};
