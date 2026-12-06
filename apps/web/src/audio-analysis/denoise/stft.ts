/**
 * Framing constants and windows for the spectral denoiser.
 *
 * A 2048-sample frame every 512 samples is 75% overlap. The analysis and
 * synthesis windows are the square root of a periodic Hann, so overlapping
 * frames add up their squared windows to a constant instead of a ripple.
 */

export const DENOISE_FRAME = 2048;

export const DENOISE_HOP = 512;

/** Periodic Hann window: 0.5 - 0.5*cos(2*pi*i/size). */
export function hannWindow({ size }: { size: number }): Float64Array {
	if (!Number.isInteger(size) || size < 2) {
		throw new RangeError("window size must be an integer of at least 2");
	}
	const window = new Float64Array(size);
	for (let i = 0; i < size; i++) {
		window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
	}
	return window;
}

/**
 * The sqrt-Hann window used on both sides of the transform. Squaring it in the
 * overlap-add recovers the Hann weighting, whose lobes sum to a constant.
 */
export function denoiseWindow({ size }: { size: number }): Float64Array {
	const hann = hannWindow({ size });
	for (let i = 0; i < size; i++) {
		hann[i] = Math.sqrt(hann[i] as number);
	}
	return hann;
}

/**
 * The constant that the squared windows of overlapping frames add up to at an
 * interior sample. Derived from the window rather than hard-coded, so it is 2
 * for the 2048/512 framing above but follows the window if the size changes.
 */
export function windowSum({
	size,
	hop,
}: {
	size: number;
	hop: number;
}): number {
	const window = denoiseWindow({ size });
	let sum = 0;
	for (let offset = 0; offset < size; offset += hop) {
		const value = window[offset] as number;
		sum += value * value;
	}
	return sum;
}

/** How many whole frames of `frameSize` fit in `length`. */
export function completeFrameCount({
	length,
	frameSize,
	hop,
}: {
	length: number;
	frameSize: number;
	hop: number;
}): number {
	if (length < frameSize) return 0;
	return Math.floor((length - frameSize) / hop) + 1;
}
