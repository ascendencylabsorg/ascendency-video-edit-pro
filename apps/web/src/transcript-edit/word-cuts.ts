/**
 * The engine of edit-by-transcript.
 *
 * The user (or an agent) deletes words from a clip's transcript; this works out
 * which parts of the clip to keep. `planTranscriptCut` returns exactly the
 * `{ start, end }` tick list that `RemoveSilencesCommand` takes as `keep`, so a
 * later order can execute the plan without translating anything.
 *
 * Pure: no DOM, no store, no FFmpeg — nothing here edits anything, the plan is
 * handed to a command that does.
 *
 * Timeline maths (mirrors `planSilenceRemoval`): a clip plays source time
 * `trimStart + (t - startTime) * rate`, so source second `s` lands on timeline
 * tick `startTime + (s * ticksPerSecond - trimStart) / rate`.
 */
import type { TranscriptionWord } from "@/transcription/types";

const TICKS_PER_SECOND = 120_000;
const ROUND_SCALE = 1e6;

export interface WordCutOptions {
	/** Pulled back from each side that touches a kept word, so no breath is left. */
	padSeconds?: number;
	/** Removals shorter than this are not worth a cut. */
	minGapSeconds?: number;
}

export const WORD_CUT_DEFAULTS = {
	padSeconds: 0.04,
	minGapSeconds: 0.12,
} as const;

/** Source seconds. */
interface SourceRange {
	start: number;
	end: number;
}

/** Timeline ticks, the shape `RemoveSilencesCommand` takes as `keep`. */
interface KeepSegment {
	start: number;
	end: number;
}

interface ResolvedOptions {
	padSeconds: number;
	minGapSeconds: number;
}

const roundSeconds = (seconds: number) =>
	Math.round(seconds * ROUND_SCALE) / ROUND_SCALE;

function resolveOptions({
	options,
}: {
	options?: WordCutOptions;
}): ResolvedOptions {
	const padSeconds = options?.padSeconds ?? WORD_CUT_DEFAULTS.padSeconds;
	const minGapSeconds =
		options?.minGapSeconds ?? WORD_CUT_DEFAULTS.minGapSeconds;

	if (!Number.isFinite(padSeconds) || padSeconds < 0) {
		throw new RangeError("padSeconds must be zero or more");
	}
	if (!Number.isFinite(minGapSeconds) || minGapSeconds < 0) {
		throw new RangeError("minGapSeconds must be zero or more");
	}

	return { padSeconds, minGapSeconds };
}

/** Sorts a copy (never the caller's array) and rejects unusable word times. */
function sortedWords({
	words,
}: {
	words: TranscriptionWord[];
}): TranscriptionWord[] {
	const sorted = [...words].sort((left, right) => left.start - right.start);

	for (const word of sorted) {
		if (!Number.isFinite(word.start) || !Number.isFinite(word.end)) {
			throw new RangeError("word times must be finite numbers");
		}
		if (word.end < word.start) {
			throw new RangeError("a word cannot end before it starts");
		}
	}

	return sorted;
}

function assertDeletedInRange({
	deleted,
	length,
}: {
	deleted: ReadonlySet<number>;
	length: number;
}): void {
	for (const index of deleted) {
		if (!Number.isInteger(index) || index < 0 || index >= length) {
			throw new RangeError(
				`deleted word index ${index} is outside the word list`,
			);
		}
	}
}

/** Consecutive deleted indexes, so a phrase removed as a block is one cut. */
function deletedRuns({
	sorted,
	deleted,
}: {
	sorted: TranscriptionWord[];
	deleted: ReadonlySet<number>;
}): { first: number; last: number }[] {
	const runs: { first: number; last: number }[] = [];

	for (let index = 0; index < sorted.length; index += 1) {
		if (!deleted.has(index)) continue;

		const run = runs[runs.length - 1];
		if (run && run.last === index - 1) {
			run.last = index;
		} else {
			runs.push({ first: index, last: index });
		}
	}

	return runs;
}

/**
 * The parts of the SOURCE audio to remove, in source seconds.
 *
 * A run's range starts at the end of the previous kept word (or 0 at the very
 * start) and ends at the start of the next kept word (or the last word's end at
 * the very end), so the pause around a removed word goes with it and no half a
 * breath is left behind. Sides touching a kept word are padded back.
 */
export function removedRangesFromWords({
	words,
	deleted,
	options,
}: {
	words: TranscriptionWord[];
	deleted: ReadonlySet<number>;
	options?: WordCutOptions;
}): SourceRange[] {
	const { padSeconds, minGapSeconds } = resolveOptions({ options });
	const sorted = sortedWords({ words });
	assertDeletedInRange({ deleted, length: sorted.length });

	const ranges: SourceRange[] = [];

	for (const run of deletedRuns({ sorted, deleted })) {
		const previous = sorted[run.first - 1];
		const next = sorted[run.last + 1];

		const boundaryStart = previous ? previous.end : 0;
		const boundaryEnd = next ? next.start : sorted[sorted.length - 1].end;

		// Padding may eat into the range, but never past its own midpoint.
		const midpoint = (boundaryStart + boundaryEnd) / 2;
		const start = previous
			? Math.min(boundaryStart + padSeconds, midpoint)
			: boundaryStart;
		const end = next
			? Math.max(boundaryEnd - padSeconds, midpoint)
			: boundaryEnd;

		const range = { start: roundSeconds(start), end: roundSeconds(end) };
		if (range.end <= range.start) continue;
		if (range.end - range.start < minGapSeconds) continue;

		ranges.push(range);
	}

	// Runs are already ordered and disjoint; this only guarantees the contract
	// for words whose times overlap.
	ranges.sort((left, right) => left.start - right.start);
	const merged: SourceRange[] = [];
	for (const range of ranges) {
		const last = merged[merged.length - 1];
		if (last && range.start <= last.end) {
			last.end = Math.max(last.end, range.end);
		} else {
			merged.push(range);
		}
	}

	return merged;
}

/**
 * Plans the cut a deleted transcript implies: the kept pieces of the clip in
 * timeline ticks (ready for `RemoveSilencesCommand`'s `keep`) and how much time
 * the cut removes.
 */
export function planTranscriptCut({
	words,
	deleted,
	element,
	fps,
	options,
}: {
	words: TranscriptionWord[];
	deleted: ReadonlySet<number>;
	element: {
		startTime: number;
		duration: number;
		trimStart: number;
		retime?: { rate?: number };
	};
	fps: { numerator: number; denominator: number };
	options?: WordCutOptions;
}): { keep: KeepSegment[]; removedTicks: number } {
	const { startTime, duration, trimStart } = element;
	const rate = element.retime?.rate ?? 1;

	if (!Number.isFinite(startTime)) {
		throw new RangeError("startTime must be a finite number");
	}
	if (!Number.isFinite(trimStart)) {
		throw new RangeError("trimStart must be a finite number");
	}
	if (!Number.isFinite(duration) || duration < 0) {
		throw new RangeError("duration must be zero or more");
	}
	if (!Number.isFinite(rate) || rate <= 0) {
		throw new RangeError("retime rate must be a positive finite number");
	}
	if (
		!Number.isFinite(fps.numerator) ||
		fps.numerator <= 0 ||
		!Number.isFinite(fps.denominator) ||
		fps.denominator <= 0
	) {
		throw new RangeError("fps needs a positive numerator and denominator");
	}

	const removed = removedRangesFromWords({ words, deleted, options });
	const clipEnd = startTime + duration;

	if (deleted.size === 0) {
		return { keep: [{ start: startTime, end: clipEnd }], removedTicks: 0 };
	}
	// Nothing survives a transcript with every word deleted — including any
	// trailing media the words never covered.
	if (words.length > 0 && deleted.size >= words.length) {
		return { keep: [], removedTicks: duration };
	}

	const clamp = (ticks: number) =>
		Math.min(Math.max(ticks, startTime), clipEnd);

	// Source seconds -> timeline ticks -> nearest frame -> back to ticks.
	const toTimelineTicks = (seconds: number) =>
		startTime + (seconds * TICKS_PER_SECOND - trimStart) / rate;

	const frameTicks = (fps.denominator * TICKS_PER_SECOND) / fps.numerator;
	// Outer round keeps ticks integral when the frame length is fractional.
	const snap = (ticks: number) =>
		Math.round(Math.round(ticks / frameTicks) * frameTicks);

	// Snap, clamp, and throw away ranges that collapsed onto a single frame.
	const mapped: SourceRange[] = [];
	for (const range of removed) {
		const start = clamp(snap(toTimelineTicks(range.start)));
		const end = clamp(snap(toTimelineTicks(range.end)));
		if (end <= start) continue;
		mapped.push({ start, end });
	}

	// Snapping can make neighbours touch, so merge before taking the complement.
	mapped.sort((left, right) => left.start - right.start);
	const cuts: SourceRange[] = [];
	for (const range of mapped) {
		const last = cuts[cuts.length - 1];
		if (last && range.start <= last.end) {
			last.end = Math.max(last.end, range.end);
		} else {
			cuts.push(range);
		}
	}

	const keep: KeepSegment[] = [];
	let cursor = startTime;
	for (const cut of cuts) {
		if (cut.start > cursor) keep.push({ start: cursor, end: cut.start });
		cursor = Math.max(cursor, cut.end);
	}
	if (cursor < clipEnd) keep.push({ start: cursor, end: clipEnd });

	const keptTicks = keep.reduce(
		(sum, segment) => sum + (segment.end - segment.start),
		0,
	);

	return { keep, removedTicks: duration - keptTicks };
}
