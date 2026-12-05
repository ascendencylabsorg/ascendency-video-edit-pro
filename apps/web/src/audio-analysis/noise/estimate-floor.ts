/**
 * Estimates a clip's noise floor from its quietest short windows.
 *
 * A downward expander needs to know how loud the steady background is before
 * it can decide what counts as signal. We split the buffer into short
 * non-overlapping windows, measure each window's RMS in dBFS, and take a low
 * percentile: a handful of loud windows (a cough, a door) must not drag the
 * estimate up, and the quiet windows are what the noise actually sounds like.
 *
 * Pure: no Web Audio, no DOM, no store.
 */

/** Length of one measurement window, in seconds. */
export const NOISE_FLOOR_WINDOW_SECONDS = 0.02;

/** The quietest level the estimate will ever report, in dBFS. */
export const NOISE_FLOOR_MIN_DB = -100;

/** Fraction of windows at or below the reported level. */
const QUIET_PERCENTILE = 0.1;

/** Floor for the RMS before the log, so digital silence stays finite. */
const MIN_RMS = 1e-10;

/**
 * 10th-percentile window level of `samples`, in dBFS, never below -100.
 *
 * Empty input has no windows to measure, so it reports the floor.
 */
export function estimateNoiseFloorDb({
	samples,
	sampleRate,
	windowSeconds = NOISE_FLOOR_WINDOW_SECONDS,
}: {
	samples: Float32Array;
	sampleRate: number;
	windowSeconds?: number;
}): number {
	if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
		throw new RangeError("sampleRate must be a finite number greater than 0");
	}
	if (!Number.isFinite(windowSeconds) || windowSeconds <= 0) {
		throw new RangeError(
			"windowSeconds must be a finite number greater than 0",
		);
	}

	if (samples.length === 0) return NOISE_FLOOR_MIN_DB;

	const windowSize = Math.max(1, Math.round(windowSeconds * sampleRate));

	// A buffer shorter than one window is measured as a single short window
	// rather than reported as unmeasurable.
	const frames = Math.max(1, Math.floor(samples.length / windowSize));
	const levels = new Float32Array(frames);

	for (let frame = 0; frame < frames; frame++) {
		const start = frame * windowSize;
		const end = Math.min(start + windowSize, samples.length);
		const size = end - start;

		let sum = 0;
		for (let i = start; i < end; i++) {
			const sample = samples[i] as number;
			sum += sample * sample;
		}

		const rms = Math.sqrt(sum / size);
		const level = 20 * Math.log10(Math.max(rms, MIN_RMS));
		levels[frame] = Math.max(level, NOISE_FLOOR_MIN_DB);
	}

	const sorted = Array.from(levels).sort((a, b) => a - b);
	const index = Math.min(
		sorted.length - 1,
		Math.floor(QUIET_PERCENTILE * sorted.length),
	);
	return sorted[index] as number;
}
