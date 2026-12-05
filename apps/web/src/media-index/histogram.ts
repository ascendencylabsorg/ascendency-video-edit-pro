export const HISTOGRAM_BINS = 16;

const CHANNEL_COUNT = 3;
const BYTES_PER_PIXEL = 4;

export function frameHistogram({
	rgba,
	width,
	height,
}: {
	rgba: Uint8ClampedArray;
	width: number;
	height: number;
}): Float32Array {
	if (
		!Number.isInteger(width) ||
		!Number.isInteger(height) ||
		width <= 0 ||
		height <= 0
	) {
		throw new RangeError("width and height must be positive integers");
	}

	const pixelCount = width * height;
	if (rgba.length !== pixelCount * BYTES_PER_PIXEL) {
		throw new RangeError(
			`rgba length ${rgba.length} does not match ${width}x${height}`,
		);
	}

	const histogram = new Float32Array(CHANNEL_COUNT * HISTOGRAM_BINS);
	for (let pixel = 0; pixel < pixelCount; pixel++) {
		const offset = pixel * BYTES_PER_PIXEL;
		for (let channel = 0; channel < CHANNEL_COUNT; channel++) {
			const bin = rgba[offset + channel] >> 4;
			histogram[channel * HISTOGRAM_BINS + bin] += 1;
		}
	}

	for (let i = 0; i < histogram.length; i++) {
		histogram[i] /= pixelCount;
	}

	return histogram;
}

export function histogramDistance({
	a,
	b,
}: {
	a: Float32Array;
	b: Float32Array;
}): number {
	if (a.length !== b.length) {
		throw new RangeError(
			`histograms must have the same length (${a.length} !== ${b.length})`,
		);
	}

	let total = 0;
	for (let i = 0; i < a.length; i++) {
		total += Math.abs(a[i] - b[i]);
	}

	return (0.5 * total) / CHANNEL_COUNT;
}
