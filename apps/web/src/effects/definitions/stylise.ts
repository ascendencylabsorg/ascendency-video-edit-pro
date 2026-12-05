import type { EffectDefinition, EffectPass } from "@/effects/types";
import type { ParamValues } from "@/params";

/** Render pass shader registered in the Rust effects pipeline. */
export const STYLISE_SHADER = "stylise";

/** Normalises a 0-100 slider to the shader's 0..1 amount, falling back to the slider default. */
function amount({
	effectParams,
	key,
	fallback,
}: {
	effectParams: ParamValues;
	key: string;
	fallback: number;
}): number {
	const value = effectParams[key];
	if (value === undefined) return fallback / 100;
	if (typeof value !== "number" || !Number.isFinite(value)) return 0;
	return Math.min(100, Math.max(0, value)) / 100;
}

/** Maps the mirror direction choice onto the shader's 0 horizontal / 1 vertical. */
function mirrorDirection({
	effectParams,
}: {
	effectParams: ParamValues;
}): number {
	return effectParams.direction === "vertical" ? 1 : 0;
}

/** Mirrors one half of the frame onto the other; the direction is the only knob. */
export function buildMirrorPasses({
	effectParams,
}: {
	effectParams: ParamValues;
}): EffectPass[] {
	const direction = mirrorDirection({ effectParams });
	return [
		{ shader: STYLISE_SHADER, uniforms: { u_stylise: [0, 0, direction, 0] } },
	];
}

/** Maps the 0-100 block size onto one pixelate pass, or none at zero. */
export function buildPixelatePasses({
	effectParams,
}: {
	effectParams: ParamValues;
}): EffectPass[] {
	const size = amount({ effectParams, key: "size", fallback: 30 });
	if (size === 0) return [];
	return [{ shader: STYLISE_SHADER, uniforms: { u_stylise: [1, size, 0, 0] } }];
}

/** Maps the 0-100 split width onto one rgb split pass, or none at zero. */
export function buildRgbSplitPasses({
	effectParams,
}: {
	effectParams: ParamValues;
}): EffectPass[] {
	const split = amount({ effectParams, key: "amount", fallback: 30 });
	if (split === 0) return [];
	return [
		{ shader: STYLISE_SHADER, uniforms: { u_stylise: [2, split, 0, 0] } },
	];
}

const slider = ({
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

export const mirrorEffectDefinition: EffectDefinition = {
	type: "mirror",
	name: "Mirror",
	keywords: ["mirror", "reflect", "reflection", "flip", "symmetry"],
	params: [
		{
			key: "direction",
			label: "Direction",
			type: "select",
			default: "horizontal",
			options: [
				{ value: "horizontal", label: "Horizontal" },
				{ value: "vertical", label: "Vertical" },
			],
		},
	],
	renderer: { passes: [], buildPasses: buildMirrorPasses },
};

export const pixelateEffectDefinition: EffectDefinition = {
	type: "pixelate",
	name: "Pixelate",
	keywords: ["pixelate", "pixel", "mosaic", "blocks", "blocky", "censor"],
	params: [slider({ key: "size", label: "Size", defaultValue: 30 })],
	renderer: { passes: [], buildPasses: buildPixelatePasses },
};

export const rgbSplitEffectDefinition: EffectDefinition = {
	type: "rgb-split",
	name: "RGB split",
	keywords: ["rgb", "split", "chromatic", "aberration", "glitch", "offset"],
	params: [slider({ key: "amount", label: "Amount", defaultValue: 30 })],
	renderer: { passes: [], buildPasses: buildRgbSplitPasses },
};
