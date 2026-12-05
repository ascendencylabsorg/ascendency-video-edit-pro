const TICKS_PER_SECOND = 120_000;

/**
 * Maps timeline bookmarks that fall inside one clip back to SOURCE seconds,
 * which is what `SplitAtCutsCommand` expects for `cutSeconds`.
 *
 * This is the exact inverse of that command's mapping
 * `timelineTick = startTime + (seconds * 120_000 - trimStart) / rate`, so
 * `startTime + (seconds * 120_000 - trimStart) / rate` fed back through it
 * returns the bookmark tick it came from. Bookmarks strictly outside the clip
 * are dropped (both edges excluded — a cut on an edge splits nothing), and the
 * result is ascending and de-duplicated. Pure: no wasm, no editor state.
 */
export function bookmarkSourceSeconds({
	bookmarkTicks,
	element,
}: {
	bookmarkTicks: number[];
	element: {
		startTime: number;
		duration: number;
		trimStart: number;
		retime?: { rate?: number };
	};
}): number[] {
	const clipStart = element.startTime;
	const clipEnd = element.startTime + element.duration;
	const rate = element.retime?.rate ?? 1;
	const seconds: number[] = [];

	for (const tick of bookmarkTicks) {
		if (tick <= clipStart || tick >= clipEnd) continue;
		seconds.push(
			(element.trimStart + (tick - clipStart) * rate) / TICKS_PER_SECOND,
		);
	}

	return Array.from(new Set(seconds)).sort((a, b) => a - b);
}
