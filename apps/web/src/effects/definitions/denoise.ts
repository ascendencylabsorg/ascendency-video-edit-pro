import type { EffectDefinition, EffectPass } from "@/effects/types";
import type { ParamValues } from "@/params";

/** Render pass shader registered in the Rust effects pipeline. */
export const DENOISE_SHADER = "denoise";

/** Normalises the 0-100 strength slider to the shader's 0..1 amount. */
function strengthAmount({
	effectParams,
}: {
	effectParams: ParamValues;
}): number {
	const value = effectParams.strength;
	if (value === undefined) return 0.5;
	if (typeof value !== "number" || !Number.isFinite(value)) return 0;
	return Math.min(100, Math.max(0, value)) / 100;
}

/** Maps the strength slider onto one edge-preserving denoise pass, or none at zero. */
export function buildDenoisePasses({
	effectParams,
}: {
	effectParams: ParamValues;
}): EffectPass[] {
	const strength = strengthAmount({ effectParams });
	if (strength === 0) return [];
	return [
		{ shader: DENOISE_SHADER, uniforms: { u_denoise: [strength, 0, 0, 0] } },
	];
}

export const denoiseEffectDefinition: EffectDefinition = {
	type: "denoise",
	name: "Reduce image noise",
	keywords: ["noise", "denoise", "grain", "clean", "reduce", "smooth"],
	params: [
		{
			key: "strength",
			label: "Strength",
			type: "number",
			default: 50,
			min: 0,
			max: 100,
			step: 1,
		},
	],
	renderer: { passes: [], buildPasses: buildDenoisePasses },
};
