/**
 * Joins the speech detected in any clip to the music clip's own timeline.
 *
 * Order D7 finds where speech is inside a source audio file, and order D8
 * turns speech ranges on the music clip into a ducking envelope. This order
 * bridges the two: it maps a range of source seconds through the speaking
 * clip's placement on the timeline and onto the music clip, so a voice-over on
 * another track can duck music that starts somewhere else entirely.
 *
 * Pure: no Web Audio, no keyframes, no store.
 */
import {
	type DuckingOptions,
	type GainPoint,
	planDucking,
} from "./plan-ducking";

const TICKS_PER_SECOND = 120_000;

/** Microsecond resolution, so equal times compare exactly. */
const MICROSECONDS = 1e6;

export interface ClipTiming {
	/** Timeline tick where the clip starts. */
	startTime: number;
	/** How long the clip lasts on the timeline, in ticks. */
	duration: number;
	/** Source tick the clip starts playing from. */
	trimStart: number;
	/** Playback speed; defaults to 1. */
	rate?: number;
}

export interface SpeechSource {
	clip: ClipTiming;
	/** Active ranges in seconds of the source audio. */
	active: { start: number; end: number }[];
}

interface TimeRange {
	start: number;
	end: number;
}

/**
 * Maps source seconds of a clip onto timeline ticks.
 *
 * A clip plays source time `trimStart + (t - startTime) * rate`, so the
 * inverse is `startTime + (seconds * 120000 - trimStart) / rate`.
 */
const sourceSecondsToTick = ({
	clip,
	rate,
	seconds,
}: {
	clip: ClipTiming;
	rate: number;
	seconds: number;
}): number =>
	clip.startTime + (seconds * TICKS_PER_SECOND - clip.trimStart) / rate;

/** Times are rounded to the microsecond so equal times compare exactly. */
const roundSeconds = (value: number): number => {
	const rounded = Math.round(value * MICROSECONDS) / MICROSECONDS;
	return rounded === 0 ? 0 : rounded;
};

/** Keeps only the part of a range inside `[min, max]`. */
const clampRange = ({
	range,
	min,
	max,
}: {
	range: TimeRange;
	min: number;
	max: number;
}): TimeRange => ({
	start: Math.min(Math.max(range.start, min), max),
	end: Math.min(Math.max(range.end, min), max),
});

/** Sorts by start and folds together ranges that overlap or touch. */
const mergeRanges = ({ ranges }: { ranges: TimeRange[] }): TimeRange[] => {
	const sorted = [...ranges].sort((a, b) => a.start - b.start);
	const merged: TimeRange[] = [];

	for (const range of sorted) {
		const previous = merged[merged.length - 1];
		if (previous && range.start - previous.end <= 0) {
			previous.end = Math.max(previous.end, range.end);
			continue;
		}
		merged.push({ ...range });
	}

	return merged;
};

/**
 * Maps every active speech range onto the music clip's timeline.
 *
 * Each range is clamped to the speaking clip's visible window and then to the
 * music clip's window, so speech that sits outside either one disappears. The
 * result is in seconds from the music clip's start, sorted and merged.
 */
export function speechOnMusicTimeline({
	music,
	sources,
}: {
	music: ClipTiming;
	sources: SpeechSource[];
}): { start: number; end: number }[] {
	if (!Number.isFinite(music.duration) || music.duration <= 0) {
		throw new RangeError(
			"music.duration must be a finite number greater than 0",
		);
	}

	const musicStart = music.startTime;
	const musicEnd = music.startTime + music.duration;
	const ranges: TimeRange[] = [];

	for (const source of sources) {
		const rate = source.clip.rate ?? 1;
		if (!Number.isFinite(rate) || rate <= 0) {
			throw new RangeError("clip rate must be a finite number greater than 0");
		}

		const visibleStart = Math.max(source.clip.startTime, musicStart);
		const visibleEnd = Math.min(
			source.clip.startTime + source.clip.duration,
			musicEnd,
		);

		for (const active of source.active) {
			if (!Number.isFinite(active.start) || !Number.isFinite(active.end)) {
				continue;
			}

			const clamped = clampRange({
				range: {
					start: sourceSecondsToTick({
						clip: source.clip,
						rate,
						seconds: active.start,
					}),
					end: sourceSecondsToTick({
						clip: source.clip,
						rate,
						seconds: active.end,
					}),
				},
				min: visibleStart,
				max: visibleEnd,
			});

			if (clamped.end <= clamped.start) continue;

			ranges.push({
				start: roundSeconds((clamped.start - musicStart) / TICKS_PER_SECOND),
				end: roundSeconds((clamped.end - musicStart) / TICKS_PER_SECOND),
			});
		}
	}

	return mergeRanges({ ranges });
}

/**
 * Plans the music ducking envelope from speech detected in any clip.
 *
 * Convenience wrapper: the ranges are mapped onto the music clip first, then
 * handed to `planDucking` with the clip's duration in seconds.
 */
export function planDuckingFromClips({
	music,
	sources,
	options,
}: {
	music: ClipTiming;
	sources: SpeechSource[];
	options?: DuckingOptions;
}): GainPoint[] {
	return planDucking({
		speech: speechOnMusicTimeline({ music, sources }),
		duration: music.duration / TICKS_PER_SECOND,
		options,
	});
}
