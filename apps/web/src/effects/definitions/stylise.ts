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

/** Reads a slider value, rounded and clamped to the shader's range, or the slider default. */
function ranged({
	effectParams,
	key,
	fallback,
	min,
	max,
}: {
	effectParams: ParamValues;
	key: string;
	fallback: number;
	min: number;
	max: number;
}): number {
	const value = effectParams[key];
	if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
	return Math.min(max, Math.max(min, Math.round(value)));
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

/** Inverts every channel; there is nothing to tune. */
export function buildInvertPasses(): EffectPass[] {
	return [{ shader: STYLISE_SHADER, uniforms: { u_stylise: [3, 0, 0, 0] } }];
}

/** Maps the 2-16 level count onto one posterize pass. */
export function buildPosterizePasses({
	effectParams,
}: {
	effectParams: ParamValues;
}): EffectPass[] {
	const levels = ranged({
		effectParams,
		key: "levels",
		fallback: 4,
		min: 2,
		max: 16,
	});
	return [
		{ shader: STYLISE_SHADER, uniforms: { u_stylise: [4, levels, 0, 0] } },
	];
}

/** Maps the 0-100 luma cutoff onto one threshold pass. */
export function buildThresholdPasses({
	effectParams,
}: {
	effectParams: ParamValues;
}): EffectPass[] {
	const level = ranged({
		effectParams,
		key: "level",
		fallback: 50,
		min: 0,
		max: 100,
	});
	return [
		{ shader: STYLISE_SHADER, uniforms: { u_stylise: [5, level, 0, 0] } },
	];
}

/** Maps the 2-12 segment count onto one kaleidoscope pass. */
export function buildKaleidoscopePasses({
	effectParams,
}: {
	effectParams: ParamValues;
}): EffectPass[] {
	const segments = ranged({
		effectParams,
		key: "segments",
		fallback: 6,
		min: 2,
		max: 12,
	});
	return [
		{ shader: STYLISE_SHADER, uniforms: { u_stylise: [6, segments, 0, 0] } },
	];
}

/** Maps the 0-100 tint strength onto one sepia pass. */
export function buildSepiaPasses({
	effectParams,
}: {
	effectParams: ParamValues;
}): EffectPass[] {
	const tint = amount({ effectParams, key: "amount", fallback: 100 });
	return [{ shader: STYLISE_SHADER, uniforms: { u_stylise: [7, tint, 0, 0] } }];
}

/** Maps the 1-4 row height and 0-100 darkness onto one scanlines pass. */
export function buildScanlinesPasses({
	effectParams,
}: {
	effectParams: ParamValues;
}): EffectPass[] {
	const height = ranged({
		effectParams,
		key: "height",
		fallback: 1,
		min: 1,
		max: 4,
	});
	const darkness = ranged({
		effectParams,
		key: "darkness",
		fallback: 50,
		min: 0,
		max: 100,
	});
	return [
		{
			shader: STYLISE_SHADER,
			uniforms: { u_stylise: [8, height, darkness, 0] },
		},
	];
}

/** Maps the 0-100 relief strength onto one emboss pass. */
export function buildEmbossPasses({
	effectParams,
}: {
	effectParams: ParamValues;
}): EffectPass[] {
	const strength = ranged({
		effectParams,
		key: "strength",
		fallback: 50,
		min: 0,
		max: 100,
	});
	return [
		{ shader: STYLISE_SHADER, uniforms: { u_stylise: [9, strength, 0, 0] } },
	];
}

const slider = ({
	key,
	label,
	defaultValue,
	min = 0,
	max = 100,
}: {
	key: string;
	label: string;
	defaultValue: number;
	min?: number;
	max?: number;
}): EffectDefinition["params"][number] => ({
	key,
	label,
	type: "number",
	default: defaultValue,
	min,
	max,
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

export const invertEffectDefinition: EffectDefinition = {
	type: "invert",
	name: "Invert",
	keywords: ["invert", "negative", "flip", "colours", "photo negative"],
	params: [],
	renderer: { passes: [], buildPasses: buildInvertPasses },
};

export const posterizeEffectDefinition: EffectDefinition = {
	type: "posterize",
	name: "Posterize",
	keywords: ["posterize", "posterise", "levels", "flat", "banding", "quantise"],
	params: [
		slider({
			key: "levels",
			label: "Levels",
			defaultValue: 4,
			min: 2,
			max: 16,
		}),
	],
	renderer: { passes: [], buildPasses: buildPosterizePasses },
};

export const thresholdEffectDefinition: EffectDefinition = {
	type: "threshold",
	name: "Threshold",
	keywords: ["threshold", "black and white", "binary", "monochrome", "cutoff"],
	params: [slider({ key: "level", label: "Level", defaultValue: 50 })],
	renderer: { passes: [], buildPasses: buildThresholdPasses },
};

export const kaleidoscopeEffectDefinition: EffectDefinition = {
	type: "kaleidoscope",
	name: "Kaleidoscope",
	keywords: ["kaleidoscope", "mirror", "symmetry", "prism", "segments"],
	params: [
		slider({
			key: "segments",
			label: "Segments",
			defaultValue: 6,
			min: 2,
			max: 12,
		}),
	],
	renderer: { passes: [], buildPasses: buildKaleidoscopePasses },
};

export const sepiaEffectDefinition: EffectDefinition = {
	type: "sepia",
	name: "Sepia",
	keywords: [
		"sepia",
		"brown",
		"vintage",
		"old photo",
		"warm",
		"tint",
		"monochrome",
	],
	params: [slider({ key: "amount", label: "Amount", defaultValue: 100 })],
	renderer: { passes: [], buildPasses: buildSepiaPasses },
};

export const scanlinesEffectDefinition: EffectDefinition = {
	type: "scanlines",
	name: "Scanlines",
	keywords: ["scanlines", "crt", "tv", "retro", "vhs", "interlace", "lines"],
	params: [
		slider({
			key: "height",
			label: "Line height",
			defaultValue: 1,
			min: 1,
			max: 4,
		}),
		slider({ key: "darkness", label: "Darkness", defaultValue: 50 }),
	],
	renderer: { passes: [], buildPasses: buildScanlinesPasses },
};

export const embossEffectDefinition: EffectDefinition = {
	type: "emboss",
	name: "Emboss",
	keywords: ["emboss", "relief", "edge", "grey", "carve", "metal"],
	params: [slider({ key: "strength", label: "Strength", defaultValue: 50 })],
	renderer: { passes: [], buildPasses: buildEmbossPasses },
};
