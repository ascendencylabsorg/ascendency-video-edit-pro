/* eslint-disable opencut/prefer-object-params -- pure maths helpers read best with positional arguments. */
import type { MediaTime } from "@/wasm";
import type {
	Transition,
	TransitionPresetId,
	TransitionRefusal,
} from "./types";

export const TICKS_PER_SEC = 120_000;
export const MAX_CAP = ticks(5 * TICKS_PER_SEC);
export const MIN_DURATION = ticks(TICKS_PER_SEC / 10);
export const SMALL_DEFAULT = ticks(TICKS_PER_SEC / 10);
export const REFUSE_BELOW = ticks(TICKS_PER_SEC / 5);
export const STEP = ticks(TICKS_PER_SEC / 10);

/** Tick count as a `MediaTime`; every value here is already an integer. */
function ticks(value: number): MediaTime {
	// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- MediaTime is a plain number at runtime.
	return value as MediaTime;
}

export interface LayoutClipInput {
	duration: MediaTime;
	transitionOut?: Pick<Transition, "duration" | "isOverlap">;
}

export interface TransitionOut {
	presetId: TransitionPresetId;
	duration: MediaTime;
	isOverlap: boolean;
}

export interface LayoutClip {
	duration: MediaTime;
	transitionOut?: TransitionOut;
}

export interface ApplyToAllPreset {
	defaultDuration: MediaTime;
	isOverlap: boolean;
	presetId: TransitionPresetId;
}

/** Longest transition the two clips can support. */
export function maxDuration(a: MediaTime, b: MediaTime): MediaTime {
	const limit = Math.min(MAX_CAP, Math.floor(a / 2), Math.floor(b / 2));
	return ticks(Math.max(0, limit));
}

/** Starting duration for a new transition, or a refusal when a clip is too short. */
export function defaultDuration(
	a: MediaTime,
	b: MediaTime,
	presetDefault: MediaTime,
): MediaTime | { refused: TransitionRefusal } {
	const shorter = Math.min(a, b);
	if (shorter >= TICKS_PER_SEC) {
		return ticks(Math.min(presetDefault, maxDuration(a, b)));
	}
	if (shorter >= REFUSE_BELOW) return SMALL_DEFAULT;
	return { refused: "too-short" };
}

function clampToRange(value: MediaTime, a: MediaTime, b: MediaTime): MediaTime {
	const max = maxDuration(a, b);
	if (max < MIN_DURATION) return max;
	if (value < MIN_DURATION) return MIN_DURATION;
	if (value > max) return max;
	return value;
}

/** Clamp a typed second count onto the allowed duration range for these clips. */
export function clampTyped(
	seconds: number,
	a: MediaTime,
	b: MediaTime,
): MediaTime {
	if (!Number.isFinite(seconds)) return clampToRange(MIN_DURATION, a, b);
	const tenths = Math.round(seconds * 10);
	return clampToRange(ticks(tenths * (TICKS_PER_SEC / 10)), a, b);
}

/** Nudge the current duration one step, staying inside the allowed range. */
export function stepDuration(
	current: MediaTime,
	direction: 1 | -1,
	a: MediaTime,
	b: MediaTime,
): MediaTime {
	return clampToRange(ticks(current + direction * STEP), a, b);
}

/** Time span a transition occupies around a cut. */
export function transitionWindow(
	cutTime: MediaTime,
	duration: MediaTime,
): { start: MediaTime; end: MediaTime } {
	const start = ticks(cutTime - Math.floor(duration / 2));
	return { start, end: ticks(start + duration) };
}

/** Linear 0..1 position inside the transition window, or null when outside it. */
export function progressAt(
	t: MediaTime,
	cutTime: MediaTime,
	duration: MediaTime,
): number | null {
	if (duration === 0) return null;
	const { start, end } = transitionWindow(cutTime, duration);
	if (t < start || t > end) return null;
	return (t - start) / duration;
}

/** Start time of each clip when laid end to end, honouring overlap transitions. */
export function layoutStarts(clips: LayoutClipInput[]): MediaTime[] {
	const starts: MediaTime[] = [];
	let cursor = 0;
	for (let i = 0; i < clips.length; i++) {
		const clip = clips[i];
		if (!clip) continue;
		starts.push(ticks(cursor));
		cursor += clip.duration;
		if (i < clips.length - 1 && clip.transitionOut?.isOverlap) {
			cursor -= clip.transitionOut.duration;
		}
	}
	return starts;
}

/** Total timeline span of the laid-out clips. */
export function totalLength(clips: LayoutClipInput[]): MediaTime {
	if (clips.length === 0) return ticks(0);
	const starts = layoutStarts(clips);
	const last = clips[clips.length - 1];
	if (!last) return ticks(0);
	return ticks(starts[starts.length - 1] + last.duration);
}

/** Whether clip B sits exactly where clip A expects it, with or without overlap. */
export function areAdjacent(
	a: { startTime: MediaTime; duration: MediaTime },
	b: { startTime: MediaTime; duration: MediaTime },
	aTransitionOut?: Pick<Transition, "duration" | "isOverlap">,
): boolean {
	const aEnd = a.startTime + a.duration;
	if (b.startTime === aEnd) return true;
	if (!aTransitionOut?.isOverlap) return false;
	return b.startTime === aEnd - aTransitionOut.duration;
}

/** Publish a transition on every clip but the last, skipping pairs too short for one. */
export function applyToAll(
	clips: LayoutClipInput[],
	preset: ApplyToAllPreset,
	duration: MediaTime,
): LayoutClip[] {
	return clips.map((clip, index) => {
		const next = clips[index + 1];
		if (!next) return { duration: clip.duration };
		const shorter = Math.min(clip.duration, next.duration);
		if (shorter < REFUSE_BELOW) return { duration: clip.duration };
		return {
			duration: clip.duration,
			transitionOut: {
				presetId: preset.presetId,
				duration: ticks(
					Math.min(duration, maxDuration(clip.duration, next.duration)),
				),
				isOverlap: preset.isOverlap,
			},
		};
	});
}

/** Duration a fresh transition should start at for these two clips. */
export function resetDuration(
	a: MediaTime,
	b: MediaTime,
	presetDefault: MediaTime,
): MediaTime | { refused: TransitionRefusal } {
	return defaultDuration(a, b, presetDefault);
}
