export const CLIP_BOOKMARK_NOTE = "Clip";
export const CLIP_BOOKMARK_COLOR = "#A78BFA";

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
