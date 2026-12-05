/** Spacing, in seconds, between interval bookmarks. */
export const INTERVAL_BOOKMARK_SECONDS = 10;

/** Note stored on every interval bookmark. */
export const INTERVAL_BOOKMARK_NOTE = "Every 10 s";

/** Timeline ticks per second. */
const TICKS_PER_SECOND = 120_000;

/** Whether a bookmark was created by the interval bookmark action. */
export function isIntervalBookmark({ note }: { note?: string }): boolean {
	return note === INTERVAL_BOOKMARK_NOTE;
}

/**
 * Timeline ticks every `everySeconds` from the start, up to but excluding the
 * end of the timeline. Values land on whole ticks: 2.5 s becomes 300_000.
 *
 * Pure: no wasm imports, so this stays testable in bun.
 */
export function intervalBookmarkTicks({
	totalTicks,
	everySeconds = INTERVAL_BOOKMARK_SECONDS,
}: {
	totalTicks: number;
	everySeconds?: number;
}): number[] {
	const step = Math.round(everySeconds * TICKS_PER_SECOND);
	if (step <= 0 || totalTicks <= 0) return [];

	const times: number[] = [];
	for (let time = 0; time < totalTicks; time += step) {
		times.push(time);
	}
	return times;
}
