import { neutralTemperature } from "@/colour/white-balance";

/**
 * Auto colour correction, the way GIMP's Colors > Auto > "White Balance" (grey-world) and
 * "Stretch Contrast" (percentile stretch) do it — the same auto-levels idea Shotcut and darktable use.
 *
 * This file is pure: it reads one frame's RGBA bytes and returns the three Colour adjust slider values that
 * would level it. The editor samples the frame; nothing here touches a canvas or a video element.
 *
 * The slider numbers are whole units in -50..50 because:
 *  - colour_adjust.wgsl:41-42 does `(c - 0.5) * (1.0 + 0.6 * contrast) + 0.5` with contrast = slider / 50, so
 *    gain g needs contrast = (g - 1) / 0.6 * 50.
 *  - colour_adjust.wgsl:39 does `c + 0.2 * brightness` with brightness = slider / 50, so an offset o needs
 *    brightness = o * 250.
 */

/** A frame's summary: mean channel levels (0..255) and the 1st/99th percentile Rec.709 luma (0..1). */
export interface FrameStats {
	mean: { r: number; g: number; b: number };
	low: number;
	high: number;
}

/** The three Colour adjust sliders Auto writes, as whole units in -50..50. */
export interface AutoAdjustValues {
	brightness: number;
	contrast: number;
	temperature: number;
}

/** Rec.709 luma weights, applied to encoded sRGB bytes exactly as a histogram would. */
const LUMA = [0.2126, 0.7152, 0.0722] as const;

const BINS = 256;
const BYTES_PER_PIXEL = 4;
const LAST_BIN = BINS - 1;

/** Percentiles taken at each end of the luma range: 1% and 99%. */
const LOW_PERCENTILE = 0.01;
const HIGH_PERCENTILE = 0.99;

/** Below this luma range the picture is flat, and contrast/brightness would only amplify noise. */
const FLAT_RANGE = 0.02;

/** The luma range a levelled picture should span before the gain hits its limit. */
const TARGET_RANGE = 0.96;

/** Gain cap: Auto may lift contrast, never lower it, and never more than this. */
const MAX_GAIN = 1.6;

/** Contrast per unit of shader gain (colour_adjust.wgsl:41-42). */
const CONTRAST_GAIN = 0.6;

/** How far the shader's brightness term may shift mid-grey (colour_adjust.wgsl:39). */
const OFFSET_LIMIT = 0.2;

/** Slider units per unit of shader offset (0.2 * 50 = 10 at the limit). */
const BRIGHTNESS_SCALE = 250;

/** Slider half-span: the effect's sliders are -50..50, and the shader divides by 50. */
const SLIDER_HALF_SPAN = 50;

/**
 * Summarises one frame from its RGBA bytes: mean red, green and blue (0..255) and the 1st and 99th
 * percentile of Rec.709 luma (0..1), read off a 256-bin histogram.
 */
export function frameStats({
	data,
	width,
	height,
}: {
	data: Uint8ClampedArray;
	width: number;
	height: number;
}): FrameStats {
	if (
		!Number.isInteger(width) ||
		!Number.isInteger(height) ||
		width <= 0 ||
		height <= 0
	) {
		throw new RangeError("width and height must be positive integers");
	}

	const pixelCount = width * height;
	if (data.length !== pixelCount * BYTES_PER_PIXEL) {
		throw new RangeError(
			`data length ${data.length} does not match ${width}x${height}`,
		);
	}

	const histogram = new Float64Array(BINS);
	let sumR = 0;
	let sumG = 0;
	let sumB = 0;

	for (let pixel = 0; pixel < pixelCount; pixel += 1) {
		const offset = pixel * BYTES_PER_PIXEL;
		const r = data[offset];
		const g = data[offset + 1];
		const b = data[offset + 2];
		sumR += r;
		sumG += g;
		sumB += b;

		const luma = (LUMA[0] * r + LUMA[1] * g + LUMA[2] * b) / 255;
		const bin = Math.min(LAST_BIN, Math.max(0, Math.round(luma * LAST_BIN)));
		histogram[bin] += 1;
	}

	return {
		mean: { r: sumR / pixelCount, g: sumG / pixelCount, b: sumB / pixelCount },
		low: percentile({ histogram, pixelCount, fraction: LOW_PERCENTILE }),
		high: percentile({ histogram, pixelCount, fraction: HIGH_PERCENTILE }),
	};
}

/**
 * The luma (0..1) of the first bin whose cumulative share reaches `fraction`, so a picture that is all one
 * grey reports that grey at both ends instead of an empty range.
 */
function percentile({
	histogram,
	pixelCount,
	fraction,
}: {
	histogram: Float64Array;
	pixelCount: number;
	fraction: number;
}): number {
	const target = pixelCount * fraction;
	let cumulative = 0;
	for (let bin = 0; bin < BINS; bin += 1) {
		cumulative += histogram[bin];
		if (cumulative >= target) {
			return bin / LAST_BIN;
		}
	}
	return 1;
}

/**
 * Solves the three sliders for one frame: grey-world white balance on the mean, and a percentile stretch for
 * contrast and brightness. Contrast is only ever raised (the stretch lifts a narrow range, never flattens a
 * wide one), and a flat picture is left alone.
 */
export function autoAdjust({ stats }: { stats: FrameStats }): AutoAdjustValues {
	const temperature = neutralTemperature({ rgb: stats.mean });
	const range = stats.high - stats.low;

	if (range < FLAT_RANGE) {
		return { brightness: 0, contrast: 0, temperature };
	}

	const gain = Math.min(MAX_GAIN, Math.max(1, TARGET_RANGE / range));
	const contrast = Math.round(((gain - 1) / CONTRAST_GAIN) * SLIDER_HALF_SPAN);

	const offset = Math.min(
		OFFSET_LIMIT,
		Math.max(-OFFSET_LIMIT, 0.5 - (stats.low + stats.high) / 2),
	);
	const brightness = Math.round(offset * BRIGHTNESS_SCALE);

	return { brightness, contrast, temperature };
}
