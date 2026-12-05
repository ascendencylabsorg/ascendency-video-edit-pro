import type { EffectDefinition, EffectPass } from "@/effects/types";
import type { ParamValues } from "@/params";

/** Render pass shader registered in the Rust effects pipeline. */
export const HSL_SHADER = "hsl";

/** Colour bands in shader uniform order. */
export const HSL_BANDS = [
	"red",
	"orange",
	"yellow",
	"green",
	"cyan",
	"blue",
	"purple",
	"magenta",
] as const;

function bandValue({
	effectParams,
	key,
}: {
	effectParams: ParamValues;
	key: string;
}): number {
	const value = effectParams[key];
	return typeof value === "number" && Number.isFinite(value) ? value / 100 : 0;
}

/** Maps the 24 band sliders onto one hsl pass, or none when every band is neutral. */
export function buildHslPasses({
	effectParams,
}: {
	effectParams: ParamValues;
}): EffectPass[] {
	const u_hue = HSL_BANDS.map((band) =>
		bandValue({ effectParams, key: `${band}Hue` }),
	);
	const u_sat = HSL_BANDS.map((band) =>
		bandValue({ effectParams, key: `${band}Saturation` }),
	);
	const u_light = HSL_BANDS.map((band) =>
		bandValue({ effectParams, key: `${band}Lightness` }),
	);
	const all = [...u_hue, ...u_sat, ...u_light];
	if (all.every((value) => value === 0)) return [];
	return [{ shader: HSL_SHADER, uniforms: { u_hue, u_sat, u_light } }];
}

const capitalise = ({ band }: { band: string }) =>
	`${band.charAt(0).toUpperCase()}${band.slice(1)}`;

export const hslEffectDefinition: EffectDefinition = {
	type: "hsl",
	name: "Colour HSL",
	keywords: [
		"hsl",
		"hue",
		"saturation",
		"lightness",
		"colour",
		"color",
		"skin",
		"sky",
		"selective colour",
	],
	params: HSL_BANDS.flatMap((band) => {
		const label = capitalise({ band });
		return [
			{
				key: `${band}Hue`,
				label: `${label} hue`,
				type: "number" as const,
				default: 0,
				min: -100,
				max: 100,
				step: 1,
			},
			{
				key: `${band}Saturation`,
				label: `${label} saturation`,
				type: "number" as const,
				default: 0,
				min: -100,
				max: 100,
				step: 1,
			},
			{
				key: `${band}Lightness`,
				label: `${label} lightness`,
				type: "number" as const,
				default: 0,
				min: -100,
				max: 100,
				step: 1,
			},
		];
	}),
	renderer: { passes: [], buildPasses: buildHslPasses },
};
