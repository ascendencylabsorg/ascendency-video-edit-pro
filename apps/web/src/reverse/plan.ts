import type { TimelineElement } from "@/timeline/types";
import { TICKS_PER_SECOND } from "@/wasm";

export type ReverseRefusal = "not-video" | "speed-changed" | "too-long";

export const REVERSE_REFUSAL_MESSAGES: Record<ReverseRefusal, string> = {
	"not-video": "Reverse works on video clips",
	"speed-changed": "Set this clip back to normal speed before reversing it",
	"too-long": "Reverse works on clips up to 2 minutes, for now",
};

/**
 * Source times of the reversed clip, in playback order. The first frame shows
 * the last source frame and so on, so playing them forward plays the clip
 * backwards.
 */
export function reversedFrameTimes({
	startSeconds,
	endSeconds,
	fps,
}: {
	startSeconds: number;
	endSeconds: number;
	fps: number;
}): number[] {
	const count = Math.round((endSeconds - startSeconds) * fps);
	if (count <= 0) return [];

	return Array.from(
		{ length: count },
		(_, index) => startSeconds + (count - 1 - index) / fps,
	);
}

/**
 * Splits `[0, count)` into pieces of `chunk` from the end backwards, so a
 * caller can decode one second of frames at a time and hold only that many
 * decoded frames in memory.
 */
export function chunkRanges({
	count,
	chunk,
}: {
	count: number;
	chunk: number;
}): Array<{ from: number; to: number }> {
	const size = Math.max(1, Math.floor(chunk));
	const ranges: Array<{ from: number; to: number }> = [];

	for (let to = count; to > 0; to -= size) {
		ranges.push({ from: Math.max(0, to - size), to });
	}

	return ranges;
}

/** A copy of each channel with its samples reversed. The inputs are untouched. */
export function reverseChannels({
	channels,
}: {
	channels: Float32Array[];
}): Float32Array[] {
	return channels.map((channel) => Float32Array.from(channel).reverse());
}

/** "clip.mov" becomes "clip (reversed).mp4". */
export function reversedName({ name }: { name: string }): string {
	const dot = name.lastIndexOf(".");
	const base = dot > 0 ? name.slice(0, dot) : name;
	return `${base} (reversed).mp4`;
}

export function reverseRefusal({
	element,
	maxSeconds = 120,
}: {
	element: TimelineElement;
	maxSeconds?: number;
}): ReverseRefusal | null {
	if (element.type !== "video") return "not-video";
	if (element.retime) return "speed-changed";
	if (element.duration / TICKS_PER_SECOND > maxSeconds) return "too-long";
	return null;
}
