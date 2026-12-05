/**
 * How close the playhead may sit to a bookmark and still count as being on it:
 * 10 ms in timeline ticks. Without this, a playhead one tick past a bookmark
 * would "jump next" to the bookmark it is already parked on.
 */
export const BOOKMARK_JUMP_TOLERANCE_TICKS = 1_200;

/**
 * Picks the bookmark to jump to from `currentTicks`.
 *
 * "next" finds the first bookmark further along than the playhead plus the
 * tolerance; "previous" finds the last one further back than the playhead
 * minus it. Returns null when there is nothing to jump to in that direction.
 * Pure: sorts a copy, so the caller's array is never touched.
 */
export function bookmarkJumpTarget({
	times,
	currentTicks,
	direction,
}: {
	times: readonly number[];
	currentTicks: number;
	direction: "previous" | "next";
}): number | null {
	const sorted = [...times].sort((a, b) => a - b);

	if (direction === "next") {
		const after = currentTicks + BOOKMARK_JUMP_TOLERANCE_TICKS;
		for (const time of sorted) {
			if (time > after) return time;
		}
		return null;
	}

	const before = currentTicks - BOOKMARK_JUMP_TOLERANCE_TICKS;
	for (let i = sorted.length - 1; i >= 0; i -= 1) {
		const time = sorted[i];
		if (time !== undefined && time < before) return time;
	}
	return null;
}
