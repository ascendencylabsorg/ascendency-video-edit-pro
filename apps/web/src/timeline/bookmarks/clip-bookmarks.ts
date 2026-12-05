import { bookmarkJumpTarget } from "./jump";

export const CLIP_BOOKMARK_NOTE = "Clip";
export const CLIP_BOOKMARK_COLOR = "#A78BFA";

/** Whether a bookmark is a clip bookmark. */
export function isClipBookmark({ note }: { note?: string }): boolean {
	return note === CLIP_BOOKMARK_NOTE;
}

/**
 * Timeline ticks where each element on a track starts, deduplicated and
 * ascending.
 *
 * Pure: no wasm imports, so this stays testable in bun.
 */
export function clipStartTicks({
	elements,
}: {
	elements: readonly { startTime: number }[];
}): number[] {
	const starts = elements.map((element) => element.startTime);
	return Array.from(new Set(starts)).sort((a, b) => a - b);
}

/**
 * Timeline ticks of the clip start to jump to from `currentTicks`.
 *
 * Shares the bookmark tolerance rules: returns null when there is no clip
 * start further along (or back) in that direction.
 */
export function clipJumpTarget({
	elements,
	currentTicks,
	direction,
}: {
	elements: readonly { startTime: number }[];
	currentTicks: number;
	direction: "previous" | "next";
}): number | null {
	return bookmarkJumpTarget({
		times: clipStartTicks({ elements }),
		currentTicks,
		direction,
	});
}
