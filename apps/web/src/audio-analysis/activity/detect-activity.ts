/* eslint-disable opencut/prefer-object-params -- the signal-processing API is positional by design. */
/**
 * Energy-based activity detection with hysteresis and hangover.
 *
 * The classic pre-neural VAD: split the signal into short non-overlapping
 * frames, measure each frame's RMS level in dBFS, and run a two-threshold state
 * machine so that brief dips inside a single utterance do not split it. The
 * result is a pair of complementary time-range lists (active / silent).
 *
 * Pure: no Web Audio, no workers, no models.
 */
import { mixToMono } from "../detect";

export const ACTIVITY_FRAME_SECONDS = 0.02;

export interface ActivityOptions {
	thresholdDb?: number;
	hysteresisDb?: number;
	minSilenceSeconds?: number;
	minActiveSeconds?: number;
	padSeconds?: number;
}

export const DEFAULT_ACTIVITY_OPTIONS = {
	thresholdDb: -40,
	hysteresisDb: 6,
	minSilenceSeconds: 0.35,
	minActiveSeconds: 0.1,
	padSeconds: 0.08,
} as const;

export interface TimeRange {
	start: number;
	end: number;
}

/** Floor for the RMS before the log, so digital silence is a finite -200 dB. */
const MIN_RMS = 1e-10;

const resolveOptions = (options: ActivityOptions) => ({
	thresholdDb: options.thresholdDb ?? DEFAULT_ACTIVITY_OPTIONS.thresholdDb,
	hysteresisDb: options.hysteresisDb ?? DEFAULT_ACTIVITY_OPTIONS.hysteresisDb,
	minSilenceSeconds:
		options.minSilenceSeconds ?? DEFAULT_ACTIVITY_OPTIONS.minSilenceSeconds,
	minActiveSeconds:
		options.minActiveSeconds ?? DEFAULT_ACTIVITY_OPTIONS.minActiveSeconds,
	padSeconds: options.padSeconds ?? DEFAULT_ACTIVITY_OPTIONS.padSeconds,
});

/**
 * Per-frame level in dBFS (full-scale sine is about -3 dB).
 *
 * `frameSize` is rounded from ACTIVITY_FRAME_SECONDS, and the partial tail of
 * the buffer is dropped, so every returned level covers a whole frame.
 */
export function frameLevelsDb(
	samples: Float32Array,
	sampleRate: number,
): Float32Array {
	if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
		throw new RangeError("sampleRate must be a positive number");
	}

	const frameSize = Math.round(ACTIVITY_FRAME_SECONDS * sampleRate);
	if (frameSize <= 0) return new Float32Array(0);

	const frames = Math.floor(samples.length / frameSize);
	const levels = new Float32Array(frames);

	for (let i = 0; i < frames; i++) {
		const start = i * frameSize;
		let sum = 0;
		for (let n = 0; n < frameSize; n++) {
			const sample = samples[start + n] as number;
			sum += sample * sample;
		}
		const rms = Math.sqrt(sum / frameSize);
		levels[i] = 20 * Math.log10(Math.max(rms, MIN_RMS));
	}

	return levels;
}

/**
 * Split the frames into runs of "active" frames using the hysteresis pair.
 *
 * Inactive until a frame reaches `thresholdDb`; once active, only a frame below
 * `thresholdDb - hysteresisDb` closes the run. Frame i covers
 * [i * frameSeconds, (i + 1) * frameSeconds), so a run of frames is a range in
 * seconds with those half-open bounds.
 */
const collectActiveRuns = ({
	levels,
	frameSeconds,
	thresholdDb,
	hysteresisDb,
}: {
	levels: Float32Array;
	frameSeconds: number;
	thresholdDb: number;
	hysteresisDb: number;
}): TimeRange[] => {
	const runs: TimeRange[] = [];
	const releaseDb = thresholdDb - hysteresisDb;
	let active = false;
	let runStart = 0;

	for (let i = 0; i < levels.length; i++) {
		const level = levels[i] as number;
		if (!active) {
			if (level >= thresholdDb) {
				active = true;
				runStart = i;
			}
			continue;
		}
		if (level < releaseDb) {
			active = false;
			runs.push({ start: runStart * frameSeconds, end: i * frameSeconds });
		}
	}

	if (active) {
		runs.push({
			start: runStart * frameSeconds,
			end: levels.length * frameSeconds,
		});
	}

	return runs;
};

/** Join runs whose gap is shorter than `minSilenceSeconds` (the hangover). */
const mergeByGap = ({
	runs,
	minSilenceSeconds,
}: {
	runs: TimeRange[];
	minSilenceSeconds: number;
}): TimeRange[] => {
	const merged: TimeRange[] = [];
	for (const run of runs) {
		const last = merged[merged.length - 1];
		if (last && run.start - last.end < minSilenceSeconds) {
			last.end = Math.max(last.end, run.end);
		} else {
			merged.push({ start: run.start, end: run.end });
		}
	}
	return merged;
};

export function detectActivity(
	channels: Float32Array[],
	sampleRate: number,
	options: ActivityOptions = {},
): { active: TimeRange[]; silent: TimeRange[]; duration: number } {
	if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
		throw new RangeError("sampleRate must be a positive number");
	}

	const empty = { active: [], silent: [], duration: 0 };
	if (channels.length === 0) return empty;

	const frameSize = Math.round(ACTIVITY_FRAME_SECONDS * sampleRate);
	if (frameSize <= 0) return empty;

	const mono = mixToMono(channels);
	const frameCount = Math.floor(mono.length / frameSize);
	if (frameCount === 0) return empty;

	const frameSeconds = frameSize / sampleRate;
	const duration = frameCount * frameSeconds;
	const levels = frameLevelsDb(mono, sampleRate);

	const {
		thresholdDb,
		hysteresisDb,
		minSilenceSeconds,
		minActiveSeconds,
		padSeconds,
	} = resolveOptions(options);

	const runs = collectActiveRuns({
		levels,
		frameSeconds,
		thresholdDb,
		hysteresisDb,
	});

	// (a) Hangover: bridge short pauses inside one utterance.
	const bridged = mergeByGap({ runs, minSilenceSeconds });

	// (b) Discard blips shorter than the minimum activity length.
	const kept = bridged.filter((run) => run.end - run.start >= minActiveSeconds);

	// (c) Pad both sides into the surrounding silence, then re-merge anything
	// that now touches or overlaps.
	const active: TimeRange[] = [];
	for (const run of kept) {
		const start = Math.max(0, run.start - padSeconds);
		const end = Math.min(duration, run.end + padSeconds);
		if (end <= start) continue;

		const last = active[active.length - 1];
		if (last && start <= last.end) {
			last.end = Math.max(last.end, end);
		} else {
			active.push({ start, end });
		}
	}

	// Silent is everything the active ranges do not cover.
	const silent: TimeRange[] = [];
	let cursor = 0;
	for (const range of active) {
		if (range.start > cursor) {
			silent.push({ start: cursor, end: range.start });
		}
		if (range.end > cursor) cursor = range.end;
	}
	if (cursor < duration) {
		silent.push({ start: cursor, end: duration });
	}

	return { active, silent, duration };
}
