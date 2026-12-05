/* eslint-disable opencut/prefer-object-params -- positional maths helpers match rules.ts. */
import type { ImageElement, VideoElement } from "@/timeline/types";
import type { MediaTime } from "@/wasm";
import { areAdjacent, transitionWindow } from "./rules";
import type { Transition } from "./types";

/**
 * The slice of a main-track clip the render plan needs. Kept structural so
 * callers can pass real timeline elements without widening their types.
 */
export type MainClip = Pick<
	VideoElement | ImageElement,
	"id" | "startTime" | "duration" | "transitionOut"
>;

export interface ActiveTransition {
	fromId: string;
	toId: string;
	presetId: string;
	params: Transition["params"];
	progress: number;
	fromClipTime: MediaTime;
	toClipTime: MediaTime;
	windowStart: MediaTime;
	windowEnd: MediaTime;
}

export interface TransitionSpan {
	fromId: string;
	toId: string;
	start: MediaTime;
	end: MediaTime;
}

export interface SourceTimeQuery {
	clipTime: number;
	trimStart: number;
	sourceDuration?: number;
	/** Identity when the clip has no retime. */
	retimeSourceTime?: (clipTime: number) => number;
}

/** MediaTime is a plain integer at runtime; the brand only guards writes. */
function ticks(value: number): MediaTime {
	// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- MediaTime is a plain number at runtime.
	return value as MediaTime;
}

interface TransitionPair {
	from: MainClip;
	to: MainClip;
	transition: Transition;
	window: { start: MediaTime; end: MediaTime };
}

/** Clips in timeline order without touching the caller's array. */
function orderedClips(mainElements: readonly MainClip[]): MainClip[] {
	return [...mainElements].sort((a, b) => {
		if (a.startTime !== b.startTime) return a.startTime - b.startTime;
		if (a.id === b.id) return 0;
		return a.id < b.id ? -1 : 1;
	});
}

/** Every adjacent pair that actually carries a valid transition, in time order. */
function transitionPairs(mainElements: readonly MainClip[]): TransitionPair[] {
	const clips = orderedClips(mainElements);
	const pairs: TransitionPair[] = [];

	for (let index = 0; index < clips.length - 1; index++) {
		const from = clips[index];
		const to = clips[index + 1];
		if (!from || !to) continue;

		const transition = from.transitionOut;
		if (!transition) continue;
		if (!areAdjacent(from, to, transition)) continue;

		const aEnd = from.startTime + from.duration;
		const cut = transition.isOverlap
			? aEnd - Math.floor(transition.duration / 2)
			: aEnd;

		pairs.push({
			from,
			to,
			transition,
			window: transitionWindow(ticks(cut), transition.duration),
		});
	}

	return pairs;
}

/**
 * The transition being blended at `t`, or null. The window's end is exclusive
 * so two neighbouring windows never both claim a frame.
 */
export function findActiveTransition(
	mainElements: readonly MainClip[],
	t: number,
): ActiveTransition | null {
	for (const { from, to, transition, window } of transitionPairs(
		mainElements,
	)) {
		if (t < window.start || t >= window.end) continue;

		return {
			fromId: from.id,
			toId: to.id,
			presetId: transition.presetId,
			params: transition.params,
			progress: (t - window.start) / transition.duration,
			fromClipTime: ticks(t - from.startTime),
			toClipTime: ticks(t - to.startTime),
			windowStart: window.start,
			windowEnd: window.end,
		};
	}

	return null;
}

/**
 * Every valid transition window in time order. The renderer uses these to keep
 * both clips rendering slightly outside their own spans.
 */
export function transitionWindows(
	mainElements: readonly MainClip[],
): TransitionSpan[] {
	return transitionPairs(mainElements).map(({ from, to, window }) => ({
		fromId: from.id,
		toId: to.id,
		start: window.start,
		end: window.end,
	}));
}

/**
 * Every clip's visible span widened by the transition windows it takes part in:
 * the start moves back for a `to` side, the end moves forward for a `from` side.
 */
export function activityRanges(
	mainElements: readonly MainClip[],
): Map<string, { activeStart: number; activeEnd: number }> {
	const ranges = new Map<string, { activeStart: number; activeEnd: number }>();

	for (const clip of mainElements) {
		ranges.set(clip.id, {
			activeStart: clip.startTime,
			activeEnd: clip.startTime + clip.duration,
		});
	}

	for (const { from, to, window } of transitionPairs(mainElements)) {
		const fromRange = ranges.get(from.id);
		if (fromRange) {
			fromRange.activeEnd = Math.max(fromRange.activeEnd, window.end);
		}

		const toRange = ranges.get(to.id);
		if (toRange) {
			toRange.activeStart = Math.min(toRange.activeStart, window.start);
		}
	}

	return ranges;
}

/**
 * Source media time to show at `clipTime`, using handles outside the trimmed
 * range when they exist; without handles the first/last frame is held. A
 * negative `clipTime` plays the media just before the in-point and is never
 * retimed, since retime only describes forward playback.
 */
export function sourceTimeAt({
	clipTime,
	trimStart,
	sourceDuration,
	retimeSourceTime,
}: SourceTimeQuery): number {
	const retime = retimeSourceTime ?? ((value: number) => value);
	const source =
		clipTime < 0
			? trimStart + clipTime
			: trimStart + retime(Math.max(0, clipTime));

	const clamped =
		sourceDuration === undefined
			? Math.max(0, source)
			: Math.min(Math.max(0, source), sourceDuration - 1);

	return Math.round(clamped);
}

/** True inside the clip's own span, or inside a window where it is either side. */
export function isClipVisibleAt(
	clip: MainClip,
	t: number,
	windows: readonly TransitionSpan[],
): boolean {
	if (t >= clip.startTime && t < clip.startTime + clip.duration) return true;

	return windows.some(
		(window) =>
			(window.fromId === clip.id || window.toId === clip.id) &&
			t >= window.start &&
			t < window.end,
	);
}
