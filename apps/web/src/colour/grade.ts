/**
 * The cinematic grade model (SDR, display-referred input). This file is the CPU reference: the GPU shader must
 * produce the same result for the same parameters, and tests compare the two.
 *
 * Order, all per pixel on straight (unpremultiplied) colour:
 *  1. Decode sRGB to linear light.
 *  2. Exposure in stops.
 *  3. White balance: temperature (blue to amber) and tint (green to magenta) as luminance-preserving channel gains.
 *  4. Contrast as a power curve around 18% mid-grey, which keeps mid-grey fixed.
 *  5. Split toning: shadow and highlight colour multipliers, weighted by perceptual luminance.
 *  6. Saturation around Rec.709 luminance.
 *  7. Highlight shoulder: a soft roll-off that maps 1 to 1, so bright areas compress instead of clipping hard.
 *  8. Encode back to sRGB, then blend with the original by `strength` in that same encoded domain.
 */

export interface GradeParameters {
	strength: number;
	exposure: number;
	temperature: number;
	tint: number;
	contrast: number;
	saturation: number;
	shadowTint: readonly [number, number, number];
	highlightTint: readonly [number, number, number];
	shoulder: number;
}

export const NEUTRAL_GRADE: GradeParameters = {
	strength: 1,
	exposure: 0,
	temperature: 0,
	tint: 0,
	contrast: 0,
	saturation: 0,
	shadowTint: [1, 1, 1],
	highlightTint: [1, 1, 1],
	shoulder: 0,
};

const LUMA = [0.2126, 0.7152, 0.0722] as const;
const MID_GREY = 0.18;
const TEMPERATURE_RANGE = 0.25;
const TINT_RANGE = 0.18;

export function srgbToLinear(value: number): number {
	return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

export function linearToSrgb(value: number): number {
	const clamped = Math.min(1, Math.max(0, value));
	return clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * clamped ** (1 / 2.4) - 0.055;
}

type Rgb = [number, number, number];

function luma({ r, g, b }: { r: number; g: number; b: number }): number {
	return LUMA[0] * r + LUMA[1] * g + LUMA[2] * b;
}

/** White-balance gains, normalised so a neutral grey keeps its luminance. */
export function whiteBalanceGains({ temperature, tint }: { temperature: number; tint: number }): Rgb {
	const r = 1 + TEMPERATURE_RANGE * temperature;
	const b = 1 - TEMPERATURE_RANGE * temperature;
	const g = 1 - TINT_RANGE * tint;
	const norm = luma({ r, g, b });
	return [r / norm, g / norm, b / norm];
}

/** Hermite smoothstep from 0 to 1. */
function smoothstep(x: number): number {
	const t = Math.min(1, Math.max(0, x));
	return t * t * (3 - 2 * t);
}

/** Grades one straight-alpha sRGB pixel (components 0..1). */
export function gradePixel({ rgb, params: p }: { rgb: readonly [number, number, number]; params: GradeParameters }): Rgb {
	let r = srgbToLinear(rgb[0]);
	let g = srgbToLinear(rgb[1]);
	let b = srgbToLinear(rgb[2]);

	const exposure = 2 ** p.exposure;
	const [wr, wg, wb] = whiteBalanceGains({ temperature: p.temperature, tint: p.tint });
	r *= exposure * wr;
	g *= exposure * wg;
	b *= exposure * wb;

	const gamma = 1 + p.contrast;
	const curve = (c: number) => (c <= 0 ? 0 : MID_GREY * (c / MID_GREY) ** gamma);
	r = curve(r);
	g = curve(g);
	b = curve(b);

	const weight = smoothstep(linearToSrgb(luma({ r, g, b })));
	r *= p.shadowTint[0] + (p.highlightTint[0] - p.shadowTint[0]) * weight;
	g *= p.shadowTint[1] + (p.highlightTint[1] - p.shadowTint[1]) * weight;
	b *= p.shadowTint[2] + (p.highlightTint[2] - p.shadowTint[2]) * weight;

	const y = luma({ r, g, b });
	const saturation = 1 + p.saturation;
	r = y + (r - y) * saturation;
	g = y + (g - y) * saturation;
	b = y + (b - y) * saturation;

	const shoulder = (c: number) => (p.shoulder <= 0 ? c : (c * (1 + p.shoulder)) / (1 + p.shoulder * c));
	const encoded: Rgb = [linearToSrgb(shoulder(r)), linearToSrgb(shoulder(g)), linearToSrgb(shoulder(b))];
	return [
		rgb[0] + (encoded[0] - rgb[0]) * p.strength,
		rgb[1] + (encoded[1] - rgb[1]) * p.strength,
		rgb[2] + (encoded[2] - rgb[2]) * p.strength,
	];
}
