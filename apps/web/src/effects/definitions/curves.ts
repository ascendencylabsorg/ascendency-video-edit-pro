import type { EffectDefinition, EffectPass } from "@/effects/types";
import type { ParamValues } from "@/params";

/** Render pass shader registered in the Rust effects pipeline. */
export const CURVES_SHADER = "curves";

/** Five output values sampled at inputs 0, 0.25, 0.5, 0.75 and 1. */
export const CURVE_PRESETS: Record<string, number[]> = {
	none: [0, 0.25, 0.5, 0.75, 1],
	lighten: [0, 0.35, 0.6, 0.85, 1],
	darken: [0, 0.15, 0.4, 0.65, 1],
	fade: [0.12, 0.3, 0.5, 0.72, 0.92],
	contrast: [0, 0.18, 0.5, 0.82, 1],
	"soft-contrast": [0.04, 0.22, 0.5, 0.78, 0.96],
};

const IDENTITY_CURVE = [0, 0.25, 0.5, 0.75, 1];

function offsetValue({
	effectParams,
	key,
}: {
	effectParams: ParamValues;
	key: string;
}): number {
	const value = effectParams[key];
	return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

function presetCurve({
	effectParams,
}: {
	effectParams: ParamValues;
}): number[] {
	const preset = effectParams.preset;
	const curve =
		typeof preset === "string" && Object.hasOwn(CURVE_PRESETS, preset)
			? CURVE_PRESETS[preset]
			: undefined;
	return [...(curve ?? CURVE_PRESETS.none)];
}

/** Per-channel curve: midpoint shifted by the slider, shoulders by half of it. */
function channelCurve({ amount }: { amount: number }): number[] {
	const shift = amount / 200;
	return [
		0,
		clamp01(0.25 + shift / 2),
		clamp01(0.5 + shift),
		clamp01(0.75 + shift / 2),
		1,
	];
}

function isIdentity({ curve }: { curve: number[] }): boolean {
	return curve.every((value, index) => value === IDENTITY_CURVE[index]);
}

/** Maps the preset and six offsets onto one curves pass, or none when fully neutral. */
export function buildCurvesPasses({
	effectParams,
}: {
	effectParams: ParamValues;
}): EffectPass[] {
	const base = presetCurve({ effectParams });
	const shadows = offsetValue({ effectParams, key: "shadows" }) / 200;
	const midtones = offsetValue({ effectParams, key: "midtones" }) / 200;
	const highlights = offsetValue({ effectParams, key: "highlights" }) / 200;
	const u_master = [
		clamp01(base[0]),
		clamp01(base[1] + shadows),
		clamp01(base[2] + midtones),
		clamp01(base[3] + highlights),
		clamp01(base[4]),
	];
	const u_red = channelCurve({
		amount: offsetValue({ effectParams, key: "red" }),
	});
	const u_green = channelCurve({
		amount: offsetValue({ effectParams, key: "green" }),
	});
	const u_blue = channelCurve({
		amount: offsetValue({ effectParams, key: "blue" }),
	});
	if (
		[u_master, u_red, u_green, u_blue].every((curve) => isIdentity({ curve }))
	) {
		return [];
	}
	return [
		{ shader: CURVES_SHADER, uniforms: { u_master, u_red, u_green, u_blue } },
	];
}

const offsetSlider = ({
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

export const curvesEffectDefinition: EffectDefinition = {
	type: "curves",
	name: "Curves",
	keywords: [
		"curves",
		"tone",
		"lighten",
		"darken",
		"fade",
		"contrast",
		"shadows",
		"highlights",
		"colour",
		"color",
	],
	params: [
		{
			key: "preset",
			label: "Preset",
			type: "select",
			default: "none",
			options: [
				{ value: "none", label: "None" },
				{ value: "lighten", label: "Lighten" },
				{ value: "darken", label: "Darken" },
				{ value: "fade", label: "Fade" },
				{ value: "contrast", label: "Contrast" },
				{ value: "soft-contrast", label: "Soft contrast" },
			],
		},
		offsetSlider({ key: "shadows", label: "Shadows" }),
		offsetSlider({ key: "midtones", label: "Midtones" }),
		offsetSlider({ key: "highlights", label: "Highlights" }),
		offsetSlider({ key: "red", label: "Red" }),
		offsetSlider({ key: "green", label: "Green" }),
		offsetSlider({ key: "blue", label: "Blue" }),
	],
	renderer: { passes: [], buildPasses: buildCurvesPasses },
};
