/**
 * Flicker measurement and correction, the way MLT's deflicker filter does it
 * for Kdenlive and Shotcut (https://www.mltframework.org/plugins/FilterDeflicker/):
 * measure each frame's mean brightness, average it over a sliding window of
 * neighbouring frames, and correct every frame by the difference between the
 * two. Arithmetic mean over window 5, as MLT's filter uses.
 */

/** Rec.709 luma weights, on a 0..1 scale. */
const LUMA_RED = 0.2126;
const LUMA_GREEN = 0.7152;
const LUMA_BLUE = 0.0722;
/** 8-bit channels map to 0..1. */
const CHANNEL_MAX = 255;

/** Neighbouring frames each side of the one being corrected: MLT's window 5. */
export const DEFAULT_FLICKER_WINDOW = 5;

/** A correction smaller than this is not visible, so the clip is not flickering. */
export const FLICKER_THRESHOLD = 0.004;

/** One Brightness slider unit adds 1/250 of a channel: see colour-adjust.ts. */
const SLIDER_PER_UNIT = 250;
const SLIDER_MIN = -50;
const SLIDER_MAX = 50;

/** Mean Rec.709 luma of RGBA bytes, 0..1. */
export function meanLuma({
	data,
	width,
	height,
}: {
	data: ArrayLike<number>;
	width: number;
	height: number;
}): number {
	const pixels = width * height;
	if (pixels <= 0) return 0;

	let total = 0;
	for (let index = 0; index < pixels; index += 1) {
		const offset = index * 4;
		const red = data[offset] ?? 0;
		const green = data[offset + 1] ?? 0;
		const blue = data[offset + 2] ?? 0;
		total +=
			(LUMA_RED * red + LUMA_GREEN * green + LUMA_BLUE * blue) / CHANNEL_MAX;
	}
	return total / pixels;
}

/**
 * Centred moving average, one value per input sample. At the ends the window
 * is clipped to the samples that exist, so the series stays the same length.
 */
export function smoothLuma({
	values,
	window = DEFAULT_FLICKER_WINDOW,
}: {
	values: number[];
	window?: number;
}): number[] {
	const half = Math.max(0, Math.floor(window / 2));
	return values.map((_value, index) => {
		const start = Math.max(0, index - half);
		const end = Math.min(values.length - 1, index + half);
		let total = 0;
		for (let cursor = start; cursor <= end; cursor += 1) {
			total += values[cursor] ?? 0;
		}
		return total / (end - start + 1);
	});
}

/** Per sample: how much its brightness differs from the smoothed series. */
export function brightnessCorrections({
	values,
	window = DEFAULT_FLICKER_WINDOW,
}: {
	values: number[];
	window?: number;
}): number[] {
	const smoothed = smoothLuma({ values, window });
	return values.map((value, index) => (smoothed[index] ?? 0) - value);
}

/**
 * A correction is a fraction of a channel; the Brightness slider `s` adds
 * `s / 250` to every channel (colour-adjust.ts maps `s` to `s / 50` and
 * colour_adjust.wgsl adds `0.2 * brightness`), so the slider is the correction
 * times 250.
 */
export function brightnessSlider({ offset }: { offset: number }): number {
	const clamped = Math.min(
		SLIDER_MAX,
		Math.max(SLIDER_MIN, offset * SLIDER_PER_UNIT),
	);
	return Math.round(clamped * 10) / 10;
}

/** True when any sample's correction is big enough to be seen. */
export function hasFlicker({
	values,
	window = DEFAULT_FLICKER_WINDOW,
}: {
	values: number[];
	window?: number;
}): boolean {
	return brightnessCorrections({ values, window }).some(
		(correction) => Math.abs(correction) >= FLICKER_THRESHOLD,
	);
}
