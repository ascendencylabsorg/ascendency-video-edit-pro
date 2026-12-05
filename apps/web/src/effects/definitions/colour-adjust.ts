import type { EffectDefinition, EffectPass } from "@/effects/types";
import type { ParamValues } from "@/params";

/** Render pass shader registered in the Rust effects pipeline. */
export const COLOUR_ADJUST_SHADER = "colour-adjust";

/** Basic colour sliders in CapCut order. */
export const COLOUR_ADJUST_KEYS = [
	"saturation",
	"temperature",
	"hue",
	"brightness",
	"contrast",
	"shine",
	"highlight",
	"shadow",
] as const;

function sliderValue({
	effectParams,
	key,
}: {
	effectParams: ParamValues;
	key: string;
}): number {
	const value = effectParams[key];
	const finite =
		typeof value === "number" && Number.isFinite(value) ? value : 0;
	return Math.min(50, Math.max(-50, finite)) / 50;
}

/** Maps the eight -50..50 sliders onto one colour-adjust pass, or none when all neutral. */
export function buildColourAdjustPasses({
	effectParams,
}: {
	effectParams: ParamValues;
}): EffectPass[] {
	const brightness = sliderValue({ effectParams, key: "brightness" });
	const contrast = sliderValue({ effectParams, key: "contrast" });
	const shine = sliderValue({ effectParams, key: "shine" });
	const highlight = sliderValue({ effectParams, key: "highlight" });
	const shadow = sliderValue({ effectParams, key: "shadow" });
	const saturation = sliderValue({ effectParams, key: "saturation" });
	const temperature = sliderValue({ effectParams, key: "temperature" });
	const hue = sliderValue({ effectParams, key: "hue" });

	const u_adjust_a = [brightness, contrast, shine, highlight];
	const u_adjust_b = [shadow, saturation, temperature, hue];
	if ([...u_adjust_a, ...u_adjust_b].every((value) => value === 0)) return [];
	return [
		{ shader: COLOUR_ADJUST_SHADER, uniforms: { u_adjust_a, u_adjust_b } },
	];
}

const slider = ({
	key,
	label,
}: {
	key: string;
	label: string;
}): EffectDefinition["params"][number] => ({
	key,
	label,
	type: "number",
	default: 0,
	min: -50,
	max: 50,
	step: 1,
});

export const colourAdjustEffectDefinition: EffectDefinition = {
	type: "colour-adjust",
	name: "Colour adjust",
	keywords: [
		"adjust",
		"colour",
		"color",
		"brightness",
		"contrast",
		"saturation",
		"temperature",
		"hue",
		"shine",
		"highlight",
		"shadow",
		"basic",
	],
	params: [
		slider({ key: "saturation", label: "Saturation" }),
		slider({ key: "temperature", label: "Temperature" }),
		slider({ key: "hue", label: "Hue" }),
		slider({ key: "brightness", label: "Brightness" }),
		slider({ key: "contrast", label: "Contrast" }),
		slider({ key: "shine", label: "Shine" }),
		slider({ key: "highlight", label: "Highlight" }),
		slider({ key: "shadow", label: "Shadow" }),
	],
	renderer: { passes: [], buildPasses: buildColourAdjustPasses },
};
