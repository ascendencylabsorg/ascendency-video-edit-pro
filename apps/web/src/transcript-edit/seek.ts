/**
 * Where a transcript word sits on the timeline.
 *
 * A word carries its times in SOURCE seconds of the clip's media; the playhead
 * needs timeline ticks. The mapping is the same one `SplitAtCutsCommand` uses
 * to place a cut (apps/web/src/commands/timeline/element/split-at-cuts.ts,
 * ~line 84): source second `s` lands on tick
 * `startTime + (s * ticksPerSecond - trimStart) / rate`.
 *
 * Pure: no DOM, no store, no editor — just arithmetic.
 */

/** Ticks per second of timeline time. */
const TICKS_PER_SECOND = 120_000;

/**
 * The timeline tick a word starts at, or `null` when the word was trimmed
 * away (its position falls outside the clip's `[startTime, startTime +
 * duration)` window, whose end is exclusive).
 */
export function wordTimelineTicks({
	seconds,
	element,
}: {
	seconds: number;
	element: {
		startTime: number;
		duration: number;
		trimStart: number;
		retime?: { rate?: number };
	};
}): number | null {
	const rate = element.retime?.rate ?? 1;
	// Identical to `toTick` in `SplitAtCutsCommand`, minus the frame snap:
	// a seek may land on any tick, not only a frame boundary.
	const ticks =
		element.startTime + (seconds * TICKS_PER_SECOND - element.trimStart) / rate;

	if (
		ticks < element.startTime ||
		ticks >= element.startTime + element.duration
	) {
		return null;
	}
	return Math.round(ticks);
}
