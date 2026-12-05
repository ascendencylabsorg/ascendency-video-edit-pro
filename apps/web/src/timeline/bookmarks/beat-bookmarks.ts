import type { Bookmark } from "@/timeline";
import type { MediaTime } from "@/wasm";

export const BEAT_BOOKMARK_COLOR = "#F5A524";
export const BEAT_BOOKMARK_NOTE = "Beat";

export type BeatEvery = 1 | 2 | 4;

const TICKS_PER_SECOND = 120_000;

type BeatFps = { numerator: number; denominator: number };

/**
 * Rounds a tick position to the nearest frame boundary using plain maths.
 *
 * Deliberately does not use `getFrameTime`: that calls into wasm, and this
 * module (plus its tests) must stay free of wasm imports.
 */
export function snapTicksToFrame({
	ticks,
	fps,
}: {
	ticks: number;
	fps: BeatFps;
}): number {
	const frames = Math.round(
		(ticks * fps.numerator) / (fps.denominator * TICKS_PER_SECOND),
	);
	return Math.round(
		(frames * fps.denominator * TICKS_PER_SECOND) / fps.numerator,
	);
}

/**
 * Maps beats (seconds of the source) onto timeline ticks for one element and
 * keeps only the ones that land inside the clip.
 *
 * An element plays source time `trimStart + (t - startTime) * rate`, so a beat
 * at source second `b` lands on `startTime + (b * 120_000 - trimStart) / rate`.
 */
export function beatTimesOnTimeline({
	beats,
	startTime,
	duration,
	trimStart,
	rate,
	every,
	fps,
}: {
	beats: number[];
	startTime: number;
	duration: number;
	trimStart: number;
	rate: number;
	every: BeatEvery;
	fps: BeatFps;
}): number[] {
	if (!Number.isFinite(rate) || rate <= 0) {
		throw new RangeError("rate must be a positive number");
	}

	const clipEnd = startTime + duration;
	const times: number[] = [];

	for (let index = 0; index < beats.length; index++) {
		if (index % every !== 0) continue;

		const sourceTicks = (beats[index] as number) * TICKS_PER_SECOND;
		const ticks = snapTicksToFrame({
			ticks: startTime + (sourceTicks - trimStart) / rate,
			fps,
		});

		if (ticks < startTime || ticks >= clipEnd) continue;
		times.push(ticks);
	}

	// Two beats can snap to the same frame, so collapse duplicates.
	return Array.from(new Set(times)).sort((a, b) => a - b);
}

/**
 * Adds a beat bookmark for every time that has no bookmark yet, leaving all
 * existing bookmarks untouched. Returns a new sorted array; inputs are not
 * mutated.
 */
export function mergeBeatBookmarks({
	bookmarks,
	times,
	note = BEAT_BOOKMARK_NOTE,
	color = BEAT_BOOKMARK_COLOR,
}: {
	bookmarks: Bookmark[];
	times: number[];
	note?: string;
	color?: string;
}): Bookmark[] {
	const taken = new Set<number>(bookmarks.map((bookmark) => bookmark.time));
	const added: Bookmark[] = [];

	for (const time of times) {
		if (taken.has(time)) continue;
		taken.add(time);
		added.push({
			// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- MediaTime is a plain number at runtime.
			time: time as MediaTime,
			note,
			color,
		});
	}

	return [...bookmarks, ...added].sort((a, b) => a.time - b.time);
}
