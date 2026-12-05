/**
 * A downward expander (noise gate) over decoded samples.
 *
 * The gate follows the signal's peak envelope. While the envelope is at or
 * above the threshold the gain ramps up to unity (attack); when the envelope
 * drops below it the gate waits out a hold so short pauses inside a phrase do
 * not chop the tail, then ramps down to the reduction gain (release).
 *
 * This is the first step of noise reduction and the only one applied per
 * sample; a later order calls it at export. Pure: no Web Audio, no store.
 */
import { estimateNoiseFloorDb } from "./estimate-floor";

export interface GateOptions {
	thresholdDb?: number;
	reductionDb?: number;
	attackSeconds?: number;
	holdSeconds?: number;
	releaseSeconds?: number;
}

export const GATE_DEFAULTS = {
	reductionDb: -18,
	attackSeconds: 0.005,
	holdSeconds: 0.08,
	releaseSeconds: 0.12,
} as const;

/** How far above the estimated noise floor the gate opens, in dB. */
export const GATE_THRESHOLD_OFFSET_DB = 6;

/** The envelope follows peaks over a window this long, in seconds. */
export const GATE_ENVELOPE_SECONDS = 0.005;

/** Smallest reduction the gate will apply, in dB. */
const MIN_REDUCTION_DB = -100;

/** dB to a linear amplitude gain. */
export function dbToGain({ db }: { db: number }): number {
	return 10 ** (db / 20);
}

const resolveOptions = ({
	thresholdDb,
	reductionDb,
	attackSeconds,
	holdSeconds,
	releaseSeconds,
}: GateOptions) => ({
	thresholdDb,
	reductionDb: reductionDb ?? GATE_DEFAULTS.reductionDb,
	attackSeconds: attackSeconds ?? GATE_DEFAULTS.attackSeconds,
	holdSeconds: holdSeconds ?? GATE_DEFAULTS.holdSeconds,
	releaseSeconds: releaseSeconds ?? GATE_DEFAULTS.releaseSeconds,
});

/**
 * Applies the gate to a copy of `samples`.
 *
 * The threshold defaults to the estimated noise floor plus 6 dB, so a quiet
 * steady hiss sits under the gate while speech and music open it.
 */
export function applyNoiseGate({
	samples,
	sampleRate,
	options = {},
}: {
	samples: Float32Array;
	sampleRate: number;
	options?: GateOptions;
}): Float32Array {
	if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
		throw new RangeError("sampleRate must be a finite number greater than 0");
	}

	const {
		thresholdDb,
		reductionDb,
		attackSeconds,
		holdSeconds,
		releaseSeconds,
	} = resolveOptions(options);

	if (
		!Number.isFinite(reductionDb) ||
		reductionDb > 0 ||
		reductionDb < MIN_REDUCTION_DB
	) {
		throw new RangeError("reductionDb must be a finite number in -100..0");
	}
	if (thresholdDb !== undefined && !Number.isFinite(thresholdDb)) {
		throw new RangeError("thresholdDb must be a finite number");
	}
	if (!Number.isFinite(attackSeconds) || attackSeconds < 0) {
		throw new RangeError("attackSeconds must be a finite, non-negative number");
	}
	if (!Number.isFinite(holdSeconds) || holdSeconds < 0) {
		throw new RangeError("holdSeconds must be a finite, non-negative number");
	}
	if (!Number.isFinite(releaseSeconds) || releaseSeconds < 0) {
		throw new RangeError(
			"releaseSeconds must be a finite, non-negative number",
		);
	}

	const result = new Float32Array(samples.length);
	if (samples.length === 0) return result;

	const resolvedThresholdDb =
		thresholdDb ??
		estimateNoiseFloorDb({ samples, sampleRate }) + GATE_THRESHOLD_OFFSET_DB;
	const threshold = dbToGain({ db: resolvedThresholdDb });
	const reductionGain = dbToGain({ db: reductionDb });

	// The envelope is the RMS over a short sliding window: the same measure the
	// noise floor is estimated with, so steady hiss (whose peaks sit well above
	// its RMS) stays under a threshold a few dB above the floor.
	const windowSize = Math.max(
		1,
		Math.round(GATE_ENVELOPE_SECONDS * sampleRate),
	);
	const squares = new Float64Array(windowSize);
	let sumOfSquares = 0;

	// Linear gain ramps, expressed as a change in gain per sample. Both ramps
	// cover the whole closed-to-open span in their configured time.
	const attackStep =
		attackSeconds > 0
			? (1 - reductionGain) / attackSeconds / sampleRate
			: Number.POSITIVE_INFINITY;
	const releaseStep =
		releaseSeconds > 0
			? (1 - reductionGain) / releaseSeconds / sampleRate
			: Number.POSITIVE_INFINITY;
	const holdSamples = Math.round(holdSeconds * sampleRate);

	// The gate starts closed: before any signal arrives there is nothing to open.
	let gain = reductionGain;
	let holdRemaining = 0;

	for (let i = 0; i < samples.length; i++) {
		const sample = samples[i] as number;
		const slot = i % windowSize;
		const square = sample * sample;
		sumOfSquares += square - squares[slot];
		squares[slot] = square;
		const envelope = Math.sqrt(
			Math.max(0, sumOfSquares) / Math.min(i + 1, windowSize),
		);

		if (envelope >= threshold) {
			holdRemaining = holdSamples;
			gain = Math.min(1, gain + attackStep);
		} else if (holdRemaining > 0) {
			holdRemaining--;
		} else {
			gain = Math.max(reductionGain, gain - releaseStep);
		}

		result[i] = sample * gain;
	}

	return result;
}
