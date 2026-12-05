/**
 * The shortest piece a beat cut may leave behind: 0.25 s in timeline ticks.
 *
 * Beats one frame apart would otherwise shred a clip into slivers that are
 * fiddly to select and pointless to edit, so cuts closer than this to the
 * previous cut (or to the end of the clip) are dropped.
 */
export const MIN_BEAT_SEGMENT_TICKS = 30_000;

/**
 * Chooses which beat times to actually cut a clip at.
 *
 * Pure arithmetic over tick positions: no wasm, no editor state. Times outside
 * the clip are ignored (both edges excluded — a cut exactly on an edge would
 * not split anything), duplicates are collapsed, and any cut that would leave
 * a piece shorter than `minSegmentTicks` is skipped. The final cut is also
 * dropped when it sits too close to the end of the clip.
 */
export function planBeatCuts({
	times,
	startTime,
	duration,
	minSegmentTicks = MIN_BEAT_SEGMENT_TICKS,
}: {
	times: number[];
	startTime: number;
	duration: number;
	minSegmentTicks?: number;
}): number[] {
	if (!Number.isFinite(minSegmentTicks) || minSegmentTicks < 1) {
		throw new RangeError(
			"minSegmentTicks must be a finite number of at least 1",
		);
	}
	if (!Number.isFinite(duration) || duration <= 0) {
		throw new RangeError("duration must be a positive number");
	}

	const clipEnd = startTime + duration;
	const inside = Array.from(
		new Set(times.filter((time) => time > startTime && time < clipEnd)),
	).sort((a, b) => a - b);

	const cuts: number[] = [];
	let last = startTime;

	for (const time of inside) {
		if (time - last < minSegmentTicks) continue;
		cuts.push(time);
		last = time;
	}

	let lastCut = cuts.length > 0 ? cuts[cuts.length - 1] : undefined;
	while (lastCut !== undefined && clipEnd - lastCut < minSegmentTicks) {
		cuts.pop();
		lastCut = cuts.length > 0 ? cuts[cuts.length - 1] : undefined;
	}

	return cuts;
}
