export type FadeShape = "linear" | "equal-power" | "logarithmic" | "s-curve";

export const FADE_SHAPES: readonly FadeShape[] = [
	"linear",
	"equal-power",
	"logarithmic",
	"s-curve",
];

/** The dB level a logarithmic fade starts (or ends) at, never true silence. */
export const LOG_FADE_FLOOR_DB = -60;

export interface FadeOptions {
	inSeconds: number;
	outSeconds: number;
	shape: FadeShape;
}

/**
 * Gain of a fade-in at progress `x` (0..1, clamped outside).
 * Pure: numbers in, a linear gain between 0 and 1 out.
 */
export function fadeInGain({
	shape,
	x,
}: {
	shape: FadeShape;
	x: number;
}): number {
	const progress = clamp({ value: x, min: 0, max: 1 });

	switch (shape) {
		case "linear":
			return progress;
		case "equal-power":
			return Math.sin((progress * Math.PI) / 2);
		case "logarithmic":
			// A straight line in dB from the floor up to 0 dB, but exactly
			// silent at the very start so a fade always begins at zero.
			return progress <= 0
				? 0
				: 10 ** ((LOG_FADE_FLOOR_DB * (1 - progress)) / 20);
		case "s-curve":
			return 0.5 - 0.5 * Math.cos(Math.PI * progress);
	}
}

/** Gain of a fade-out at progress `x` (0..1): the fade-in curve mirrored. */
export function fadeOutGain({
	shape,
	x,
}: {
	shape: FadeShape;
	x: number;
}): number {
	return fadeInGain({ shape, x: 1 - x });
}

/** Both sides of a crossfade at progress `x` (0..1). */
export function crossfadeGains({ shape, x }: { shape: FadeShape; x: number }): {
	from: number;
	to: number;
} {
	return { from: fadeOutGain({ shape, x }), to: fadeInGain({ shape, x }) };
}

/**
 * Applies a fade-in and a fade-out to a copy of `samples`.
 * Pure: the input array is never mutated.
 */
export function applyFade({
	samples,
	sampleRate,
	inSeconds,
	outSeconds,
	shape,
}: FadeOptions & { samples: Float32Array; sampleRate: number }): Float32Array {
	if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
		throw new RangeError("sampleRate must be a finite number greater than 0");
	}
	if (!Number.isFinite(inSeconds) || inSeconds < 0) {
		throw new RangeError("inSeconds must be a finite number of 0 or more");
	}
	if (!Number.isFinite(outSeconds) || outSeconds < 0) {
		throw new RangeError("outSeconds must be a finite number of 0 or more");
	}

	const length = samples.length;
	const result = new Float32Array(samples);

	let inSamples = Math.min(Math.round(inSeconds * sampleRate), length);
	let outSamples = Math.min(Math.round(outSeconds * sampleRate), length);

	// Fades longer than the clip share what little room there is.
	const requested = inSamples + outSamples;
	if (requested > length) {
		const scale = length / requested;
		inSamples = Math.floor(inSamples * scale);
		outSamples = Math.floor(outSamples * scale);
	}

	const fadeOutStart = length - outSamples;

	for (let i = 0; i < length; i++) {
		if (i < inSamples) {
			result[i] = samples[i] * fadeInGain({ shape, x: i / inSamples });
		} else if (i >= fadeOutStart) {
			// The last sample lands on x = (outSamples - 1) / outSamples rather
			// than an exact 0, so the curve alone decides the tail.
			const x = (i - fadeOutStart) / outSamples;
			result[i] = samples[i] * fadeOutGain({ shape, x });
		}
	}

	return result;
}

function clamp({
	value,
	min,
	max,
}: {
	value: number;
	min: number;
	max: number;
}): number {
	return Math.min(Math.max(value, min), max);
}
