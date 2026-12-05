/**
 * Planning for "remove the silences" on a single timeline clip.
 *
 * Order D7 already knows which parts of the SOURCE audio are silent (seconds).
 * This module maps those ranges onto the timeline through the clip's geometry
 * and works out the pieces of the clip to KEEP. Pure: nothing here sends
 * commands or touches the store — a later order executes the plan.
 *
 * Timeline maths: a clip plays source time `trimStart + (t - startTime) * rate`,
 * so source second `s` lands on timeline tick
 * `startTime + (s * ticksPerSecond - trimStart) / rate`.
 */
const TICKS_PER_SECOND = 120_000;

export const MIN_SILENCE_TO_REMOVE_SECONDS = 0.5;
export const MIN_KEEP_SECONDS = 0.2;

export interface KeepSegment {
	/** Timeline ticks, inclusive start. */
	start: number;
	/** Timeline ticks, exclusive end. */
	end: number;
}

export interface SilenceRemovalPlan {
	keep: KeepSegment[];
	removedTicks: number;
}

interface SilentRange {
	start: number;
	end: number;
}

export function planSilenceRemoval({
	silent,
	startTime,
	duration,
	trimStart,
	rate,
	fps,
	minSilenceSeconds = MIN_SILENCE_TO_REMOVE_SECONDS,
	minKeepSeconds = MIN_KEEP_SECONDS,
}: {
	silent: SilentRange[];
	startTime: number;
	duration: number;
	trimStart: number;
	rate: number;
	fps: { numerator: number; denominator: number };
	minSilenceSeconds?: number;
	minKeepSeconds?: number;
}): SilenceRemovalPlan {
	if (!Number.isFinite(rate) || rate <= 0) {
		throw new RangeError("rate must be a positive finite number");
	}
	if (!Number.isFinite(duration) || duration <= 0) {
		throw new RangeError("duration must be a positive finite number");
	}
	if (!Number.isFinite(minSilenceSeconds) || minSilenceSeconds < 0) {
		throw new RangeError("minSilenceSeconds must be zero or more");
	}
	if (!Number.isFinite(minKeepSeconds) || minKeepSeconds < 0) {
		throw new RangeError("minKeepSeconds must be zero or more");
	}

	const clipEnd = startTime + duration;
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
	const mapped: SilentRange[] = [];
	for (const range of silent) {
		const start = clamp(snap(toTimelineTicks(range.start)));
		const end = clamp(snap(toTimelineTicks(range.end)));
		if (end <= start) continue;
		mapped.push({ start, end });
	}

	// Sort without touching the caller's array, then merge anything overlapping.
	mapped.sort((a, b) => a.start - b.start);
	const merged: SilentRange[] = [];
	for (const range of mapped) {
		const last = merged[merged.length - 1];
		if (last && range.start <= last.end) {
			last.end = Math.max(last.end, range.end);
		} else {
			merged.push({ start: range.start, end: range.end });
		}
	}

	// Pauses too short to be worth a cut are left alone.
	const minSilenceTicks = minSilenceSeconds * TICKS_PER_SECOND;
	const cuts = merged.filter(
		(range) => range.end - range.start >= minSilenceTicks,
	);

	// Keep is the complement of the cuts inside the clip.
	const keep: KeepSegment[] = [];
	let cursor = startTime;
	for (const cut of cuts) {
		if (cut.start > cursor) keep.push({ start: cursor, end: cut.start });
		cursor = Math.max(cursor, cut.end);
	}
	if (cursor < clipEnd) keep.push({ start: cursor, end: clipEnd });

	// Speech snippets shorter than the minimum are not worth keeping; dropping
	// them folds them into the removed time.
	const minKeepTicks = minKeepSeconds * TICKS_PER_SECOND;
	const kept = keep.filter(
		(segment) => segment.end - segment.start >= minKeepTicks,
	);

	const keptTicks = kept.reduce(
		(sum, segment) => sum + (segment.end - segment.start),
		0,
	);

	return { keep: kept, removedTicks: duration - keptTicks };
}
