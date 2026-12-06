import type { EffectDefinition, EffectPass } from "@/effects/types";
import type { ParamValues } from "@/params";
import { findLookByKey, lookKey, LOOKS, resolveGrade } from "@/colour/looks";
import type { LookParameters } from "@/editing/operations";
import { LOOK_EFFECT_TYPE } from "@/editing/constants";

/** Render pass shader registered in the Rust effects pipeline (contract: docs/engineering/contracts/colour-grade-v1.md). */
export const COLOUR_GRADE_SHADER = "colour-grade";

const DEFAULT_LOOK = lookKey(LOOKS[0]);

function numberParam({ params, key }: { params: ParamValues; key: string }): number | undefined {
	const value = params[key];
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** Turns a clip's look reference and adjustments into the single `colour-grade` pass. */
export function buildCinematicLookPasses({ effectParams }: { effectParams: ParamValues }): EffectPass[] {
	const key = typeof effectParams.look === "string" ? effectParams.look : DEFAULT_LOOK;
	const look = findLookByKey(key) ?? LOOKS[0];
	const adjustments: LookParameters = {
		strength: numberParam({ params: effectParams, key: "strength" }),
		exposure: numberParam({ params: effectParams, key: "exposure" }),
		temperature: numberParam({ params: effectParams, key: "temperature" }),
		tint: numberParam({ params: effectParams, key: "tint" }),
		contrast: numberParam({ params: effectParams, key: "contrast" }),
		saturation: numberParam({ params: effectParams, key: "saturation" }),
	};
	const grade = resolveGrade({ look, adjustments });
	return [
		{
			shader: COLOUR_GRADE_SHADER,
			uniforms: {
				u_grade_a: [grade.exposure, grade.temperature, grade.tint, grade.contrast],
				u_grade_b: [grade.saturation, grade.shoulder, grade.strength, 0],
				u_shadow_tint: [...grade.shadowTint, 0],
				u_highlight_tint: [...grade.highlightTint, 0],
			},
		},
	];
}

const slider = ({ key, label, min, max }: { key: string; label: string; min: number; max: number }) =>
	({ key, label, type: "number", default: 0, min, max, step: 0.01 }) as const;

export const cinematicLookEffectDefinition: EffectDefinition = {
	type: LOOK_EFFECT_TYPE,
	name: "Cinematic look",
	keywords: ["look", "grade", "colour", "color", "cinematic", "warm", "cool", "film", "mono", ...LOOKS.flatMap((look) => look.keywords)],
	params: [
		{
			key: "look",
			label: "Look",
			type: "select",
			default: DEFAULT_LOOK,
			options: LOOKS.map((look) => ({ value: lookKey(look), label: look.name })),
		},
		{ key: "strength", label: "Intensity", type: "number", default: 1, min: 0, max: 100, step: 1, displayMultiplier: 100 },
		slider({ key: "exposure", label: "Exposure", min: -2, max: 2 }),
		slider({ key: "temperature", label: "Temperature", min: -1, max: 1 }),
		slider({ key: "tint", label: "Tint", min: -1, max: 1 }),
		slider({ key: "contrast", label: "Contrast", min: -0.9, max: 1 }),
		slider({ key: "saturation", label: "Saturation", min: -1, max: 1 }),
	],
	renderer: { passes: [], buildPasses: buildCinematicLookPasses },
};
