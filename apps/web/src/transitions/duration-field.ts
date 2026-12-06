/* eslint-disable opencut/prefer-object-params -- pure maths helpers read best with positional arguments. */
import type { MediaTime } from "@/wasm";
import { MIN_DURATION, TICKS_PER_SEC, clampTyped, maxDuration } from "./rules";

interface ClipLike {
	id: string;
	startTime: MediaTime;
	duration: MediaTime;
}

/** The clip that starts right after `elementId`, sorted by start then id. */
export function nextClipOf<T extends ClipLike>(
	mainElements: readonly T[],
	elementId: string,
): T | undefined {
	const ordered = [...mainElements].sort((a, b) => {
		if (a.startTime !== b.startTime) return a.startTime - b.startTime;
		if (a.id === b.id) return 0;
		return a.id < b.id ? -1 : 1;
	});
	const index = ordered.findIndex((element) => element.id === elementId);
	if (index === -1) return undefined;
	return ordered[index + 1];
}

/** Allowed transition duration for two clips, in seconds. */
export function durationLimits(
	a: MediaTime,
	b: MediaTime,
): { min: number; max: number } {
	return {
		min: MIN_DURATION / TICKS_PER_SEC,
		max: maxDuration(a, b) / TICKS_PER_SEC,
	};
}

/** Tick count as the one-decimal seconds string the field shows. */
export function secondsToDisplay(ticks: number): string {
	return (ticks / TICKS_PER_SEC).toFixed(1);
}

/** Typed seconds clamped onto the allowed range, or null when not a number. */
export function parseSecondsInput(
	input: string,
	a: MediaTime,
	b: MediaTime,
): MediaTime | null {
	const parsed = parseFloat(input);
	if (Number.isNaN(parsed)) return null;
	return clampTyped(parsed, a, b);
}
