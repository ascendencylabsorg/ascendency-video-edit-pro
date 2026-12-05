/**
 * A feed-forward compressor over decoded samples.
 *
 * The detector is the peak magnitude across channels, held with an instant
 * attack and a one-pole decay, so the gain computer sees the signal's peak
 * rather than dipping at every zero crossing. The gain change is then smoothed
 * with an attack/release one-pole, and the same gain is applied to every
 * channel so a stereo image does not wander.
 *
 * This is the middle stage of the "Enhance voice" chain (denoise ->
 * compressor -> limiter). Pure: no Web Audio, no store, no dependencies.
 */

export interface CompressorOptions {
	thresholdDb: number;
	ratio: number;
	kneeDb: number;
	attackSeconds: number;
	releaseSeconds: number;
	makeupDb: number | "auto";
}

export const COMPRESSOR_DEFAULTS = {
	thresholdDb: -20,
	ratio: 3,
	kneeDb: 6,
	attackSeconds: 0.01,
	releaseSeconds: 0.15,
	makeupDb: "auto" as const,
};

/** Digital silence, in dBFS, fed to the gain computer. */
const SILENCE_DB = -120;

/**
 * Static gain change of the soft-knee curve, in dB (always <= 0).
 *
 * Below the knee the signal passes untouched. Inside the knee the gain eases
 * into the ratio over a quadratic shoulder, and above it the usual
 * `threshold + offset / ratio` line takes over. Both joins are continuous.
 */
export function compressorGainDb({
	inputDb,
	thresholdDb,
	ratio,
	kneeDb,
}: {
	inputDb: number;
	thresholdDb: number;
	ratio: number;
	kneeDb: number;
}): number {
	const offset = inputDb - thresholdDb;

	if (2 * offset < -kneeDb) return 0;

	if (kneeDb > 0 && 2 * Math.abs(offset) <= kneeDb) {
		const shoulder = offset + kneeDb / 2;
		return ((1 / ratio - 1) * shoulder * shoulder) / (2 * kneeDb);
	}

	return thresholdDb + offset / ratio - inputDb;
}

/**
 * Applies the compressor to a copy of `channels`.
 *
 * The detector is linked: the loudest channel drives the gain for all of them,
 * so a hard-panned transient cannot shift the stereo image.
 */
export function compress({
	channels,
	sampleRate,
	options = {},
}: {
	channels: Float32Array[];
	sampleRate: number;
	options?: Partial<CompressorOptions>;
}): Float32Array[] {
	if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
		throw new RangeError("sampleRate must be a finite number greater than 0");
	}

	const thresholdDb = options.thresholdDb ?? COMPRESSOR_DEFAULTS.thresholdDb;
	const ratio = options.ratio ?? COMPRESSOR_DEFAULTS.ratio;
	const kneeDb = options.kneeDb ?? COMPRESSOR_DEFAULTS.kneeDb;
	const attackSeconds =
		options.attackSeconds ?? COMPRESSOR_DEFAULTS.attackSeconds;
	const releaseSeconds =
		options.releaseSeconds ?? COMPRESSOR_DEFAULTS.releaseSeconds;

	if (!Number.isFinite(ratio) || ratio < 1) {
		throw new RangeError("ratio must be a finite number of 1 or more");
	}
	if (!Number.isFinite(kneeDb) || kneeDb < 0) {
		throw new RangeError("kneeDb must be a finite, non-negative number");
	}
	if (!Number.isFinite(attackSeconds) || attackSeconds < 0) {
		throw new RangeError("attackSeconds must be a finite, non-negative number");
	}
	if (!Number.isFinite(releaseSeconds) || releaseSeconds < 0) {
		throw new RangeError(
			"releaseSeconds must be a finite, non-negative number",
		);
	}
	if (!Number.isFinite(thresholdDb) || thresholdDb > 0) {
		throw new RangeError("thresholdDb must be a finite number of 0 or less");
	}

	if (channels.length === 0) return [];

	const length = (channels[0] as Float32Array).length;
	for (const channel of channels) {
		if (channel.length !== length) {
			throw new RangeError("channels must all be the same length");
		}
	}

	const outputs = channels.map(() => new Float32Array(length));
	if (length === 0) return outputs;

	// "auto" takes half the reduction a full-scale signal gets: the usual
	// compromise between restoring level and not undoing the work.
	const makeupDb =
		options.makeupDb === undefined || options.makeupDb === "auto"
			? -compressorGainDb({ inputDb: 0, thresholdDb, ratio, kneeDb }) / 2
			: options.makeupDb;

	// Zero seconds means "instant", which the coefficients express naturally:
	// exp(-1 / 0) collapses to 0, so the smoothed gain jumps to its target.
	const attackCoefficient = Math.exp(-1 / (attackSeconds * sampleRate));
	const releaseCoefficient = Math.exp(-1 / (releaseSeconds * sampleRate));

	let detector = 0;
	let gainDb = 0;

	for (let i = 0; i < length; i++) {
		let peak = 0;
		for (const channel of channels) {
			const magnitude = Math.abs(channel[i] as number);
			if (magnitude > peak) peak = magnitude;
		}

		// Instant attack, one-pole decay: a peak stays detected long enough for
		// the gain to react to it instead of chasing every zero crossing.
		detector = Math.max(peak, releaseCoefficient * detector);

		const levelDb = detector > 0 ? 20 * Math.log10(detector) : SILENCE_DB;
		const targetDb = compressorGainDb({
			inputDb: levelDb,
			thresholdDb,
			ratio,
			kneeDb,
		});
		const coefficient =
			targetDb < gainDb ? attackCoefficient : releaseCoefficient;
		gainDb = coefficient * gainDb + (1 - coefficient) * targetDb;

		const gain = 10 ** ((gainDb + makeupDb) / 20);
		for (let channel = 0; channel < channels.length; channel++) {
			(outputs[channel] as Float32Array)[i] =
				(channels[channel] as Float32Array)[i] * gain;
		}
	}

	return outputs;
}
