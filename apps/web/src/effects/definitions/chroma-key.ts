import type { EffectDefinition, EffectPass } from "@/effects/types";
import type { ParamValues } from "@/params";

/** Render pass shader registered in the Rust effects pipeline. */
export const CHROMA_KEY_SHADER = "chroma-key";

/** Fallback key color, used for a missing or malformed hex value. */
const DEFAULT_KEY_COLOR: [number, number, number] = [0, 1, 0];

/** Widest similarity and softness the shader takes from a 0-100 slider. */
const SLIDER_RANGE = 0.6;

/** Reads a 0-100 slider as a raw 0-100 number, falling back when unusable. */
function slider({
	effectParams,
	key,
	fallback,
}: {
	effectParams: ParamValues;
	key: string;
	fallback: number;
}): number {
	const value = effectParams[key];
	if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
	return Math.min(100, Math.max(0, value));
}

/** Parses "#RRGGBB" or "#RRGGBBAA" (alpha ignored) into 0..1 channels. */
function keyColor({
	effectParams,
}: {
	effectParams: ParamValues;
}): [number, number, number] {
	const value = effectParams.keyColor;
	if (typeof value !== "string") return DEFAULT_KEY_COLOR;
	const match = /^#([0-9a-fA-F]{6})(?:[0-9a-fA-F]{2})?$/.exec(value);
	if (!match) return DEFAULT_KEY_COLOR;
	const hex = match[1];
	return [
		Number.parseInt(hex.slice(0, 2), 16) / 255,
		Number.parseInt(hex.slice(2, 4), 16) / 255,
		Number.parseInt(hex.slice(4, 6), 16) / 255,
	];
}

/** Maps the key color and three sliders onto one chroma key pass. */
export function buildChromaKeyPasses({
	effectParams,
}: {
	effectParams: ParamValues;
}): EffectPass[] {
	const [r, g, b] = keyColor({ effectParams });
	const similarity =
		(slider({ effectParams, key: "strength", fallback: 40 }) / 100) *
		SLIDER_RANGE;
	const softness =
		(slider({ effectParams, key: "softness", fallback: 10 }) / 100) *
		SLIDER_RANGE;
	const spill = slider({ effectParams, key: "spill", fallback: 50 }) / 100;
	return [
		{
			shader: CHROMA_KEY_SHADER,
			uniforms: {
				u_chroma_key: [r, g, b, similarity],
				u_chroma_edge: [softness, spill, 0, 0],
			},
		},
	];
}

const sliderParam = ({
	key,
	label,
	defaultValue,
}: {
	key: string;
	label: string;
	defaultValue: number;
}): EffectDefinition["params"][number] => ({
	key,
	label,
	type: "number",
	default: defaultValue,
	min: 0,
	max: 100,
	step: 1,
});

export const chromaKeyEffectDefinition: EffectDefinition = {
	type: "chroma-key",
	name: "Chroma key",
	keywords: ["green screen", "blue screen", "key", "remove background"],
	params: [
		{
			key: "keyColor",
			label: "Key color",
			type: "color",
			default: "#00FF00",
		},
		sliderParam({ key: "strength", label: "Strength", defaultValue: 40 }),
		sliderParam({ key: "softness", label: "Softness", defaultValue: 10 }),
		sliderParam({ key: "spill", label: "Spill", defaultValue: 50 }),
	],
	renderer: { passes: [], buildPasses: buildChromaKeyPasses },
};
