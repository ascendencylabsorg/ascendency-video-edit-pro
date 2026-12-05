export const BASE_BUCKET = 256;

export interface PeakLevel {
	samplesPerBucket: number;
	min: Float32Array;
	max: Float32Array;
	rms: Float32Array;
}

export interface PeakPyramid {
	sampleRate: number;
	length: number;
	levels: PeakLevel[];
}

/**
 * Min/max/rms pyramid of a mono mixdown, for timeline waveform drawing.
 * Level 0 buckets BASE_BUCKET samples; every level above merges pairs of the
 * level below, so `samplesPerBucket` doubles.
 */
export function buildPeakPyramid({
	channels,
	sampleRate,
}: {
	channels: Float32Array[];
	sampleRate: number;
}): PeakPyramid {
	if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
		throw new RangeError("sampleRate must be a positive number");
	}
	if (channels.length === 0) {
		return { sampleRate, length: 0, levels: [] };
	}

	let length = Number.POSITIVE_INFINITY;
	for (const channel of channels) {
		if (channel.length < length) length = channel.length;
	}
	if (length === 0) {
		return { sampleRate, length: 0, levels: [] };
	}

	const bucketCount = Math.ceil(length / BASE_BUCKET);
	const min = new Float32Array(bucketCount);
	const max = new Float32Array(bucketCount);
	const rms = new Float32Array(bucketCount);
	const channelCount = channels.length;

	// One pass over the samples: mix to mono, then accumulate per bucket.
	for (let bucket = 0; bucket < bucketCount; bucket++) {
		const start = bucket * BASE_BUCKET;
		const end = Math.min(start + BASE_BUCKET, length);
		let lowest = Number.POSITIVE_INFINITY;
		let highest = Number.NEGATIVE_INFINITY;
		let squares = 0;

		for (let i = start; i < end; i++) {
			let sum = 0;
			for (const channel of channels) sum += channel[i] as number;
			const sample = sum / channelCount;

			if (sample < lowest) lowest = sample;
			if (sample > highest) highest = sample;
			squares += sample * sample;
		}

		min[bucket] = lowest;
		max[bucket] = highest;
		rms[bucket] = Math.sqrt(squares / (end - start));
	}

	const levels: PeakLevel[] = [
		{ samplesPerBucket: BASE_BUCKET, min, max, rms },
	];

	while ((levels[levels.length - 1] as PeakLevel).min.length > 1) {
		const below = levels[levels.length - 1] as PeakLevel;
		const count = below.min.length;
		const upperCount = Math.ceil(count / 2);
		const upperMin = new Float32Array(upperCount);
		const upperMax = new Float32Array(upperCount);
		const upperRms = new Float32Array(upperCount);

		for (let i = 0; i < upperCount; i++) {
			const a = i * 2;
			const b = a + 1;

			if (b >= count) {
				// Odd bucket count: the last bucket is copied up unchanged.
				upperMin[i] = below.min[a] as number;
				upperMax[i] = below.max[a] as number;
				upperRms[i] = below.rms[a] as number;
				continue;
			}

			const minA = below.min[a] as number;
			const minB = below.min[b] as number;
			const maxA = below.max[a] as number;
			const maxB = below.max[b] as number;
			const rmsA = below.rms[a] as number;
			const rmsB = below.rms[b] as number;

			upperMin[i] = Math.min(minA, minB);
			upperMax[i] = Math.max(maxA, maxB);
			upperRms[i] = Math.sqrt((rmsA * rmsA + rmsB * rmsB) / 2);
		}

		levels.push({
			samplesPerBucket: below.samplesPerBucket * 2,
			min: upperMin,
			max: upperMax,
			rms: upperRms,
		});
	}

	return { sampleRate, length, levels };
}

/**
 * Level whose bucket is the closest fit to `samplesPerPixel` without exceeding
 * it. Zoomed in past level 0 falls back to level 0; an empty pyramid has none.
 */
export function pickLevel({
	pyramid,
	samplesPerPixel,
}: {
	pyramid: PeakPyramid;
	samplesPerPixel: number;
}): PeakLevel | undefined {
	let picked: PeakLevel | undefined;
	for (const level of pyramid.levels) {
		if (level.samplesPerBucket > samplesPerPixel) break;
		picked = level;
	}
	return picked ?? pyramid.levels[0];
}

/** Min/max over the buckets overlapping the sample range [start, end). */
export function peaksInRange({
	level,
	startSample,
	endSample,
}: {
	level: PeakLevel;
	startSample: number;
	endSample: number;
}): { min: number; max: number } {
	const count = level.min.length;
	if (count === 0 || endSample <= startSample) return { min: 0, max: 0 };

	const spb = level.samplesPerBucket;
	let first = Math.floor(startSample / spb);
	let last = Math.ceil(endSample / spb) - 1;

	if (first < 0) first = 0;
	if (last > count - 1) last = count - 1;
	if (first > last) return { min: 0, max: 0 };

	let min = Number.POSITIVE_INFINITY;
	let max = Number.NEGATIVE_INFINITY;
	for (let i = first; i <= last; i++) {
		const bucketMin = level.min[i] as number;
		const bucketMax = level.max[i] as number;
		if (bucketMin < min) min = bucketMin;
		if (bucketMax > max) max = bucketMax;
	}
	return { min, max };
}
