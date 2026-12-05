import type { EffectDefinition, EffectPass } from "@/effects/types";
import type { ParamValues } from "@/params";

/** Render pass shader registered in the Rust effects pipeline. */
export const FINISHING_SHADER = "finishing";

function amount({
	effectParams,
	key,
}: {
	effectParams: ParamValues;
	key: string;
}): number {
	const value = effectParams[key];
	return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/** Maps the four 0-100 (or -50..50) sliders onto the shader's normalised amounts. */
export function buildFinishingPasses({
	effectParams,
}: {
	effectParams: ParamValues;
}): EffectPass[] {
	const u_finish = [
		amount({ effectParams, key: "sharpen" }) / 100,
		amount({ effectParams, key: "vignette" }) / 50,
		amount({ effectParams, key: "fade" }) / 100,
		amount({ effectParams, key: "grain" }) / 100,
	];
	if (u_finish.every((value) => value === 0)) return [];
	return [{ shader: FINISHING_SHADER, uniforms: { u_finish } }];
}

export const finishingEffectDefinition: EffectDefinition = {
	type: "finishing",
	name: "Finishing",
	keywords: [
		"sharpen",
		"sharpness",
		"vignette",
		"fade",
		"grain",
		"film grain",
		"finish",
	],
	params: [
		{
			key: "sharpen",
			label: "Sharpen",
			type: "number",
			default: 0,
			min: 0,
			max: 100,
			step: 1,
		},
		{
			key: "vignette",
			label: "Vignette",
			type: "number",
			default: 0,
			min: -50,
			max: 50,
			step: 1,
		},
		{
			key: "fade",
			label: "Fade",
			type: "number",
			default: 0,
			min: 0,
			max: 100,
			step: 1,
		},
		{
			key: "grain",
			label: "Grain",
			type: "number",
			default: 0,
			min: 0,
			max: 100,
			step: 1,
		},
	],
	renderer: { passes: [], buildPasses: buildFinishingPasses },
};
