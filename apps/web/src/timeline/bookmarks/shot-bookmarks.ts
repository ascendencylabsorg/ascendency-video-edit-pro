import { snapTicksToFrame } from "./beat-bookmarks";

export const SHOT_BOOKMARK_NOTE = "Shot";
export const SHOT_BOOKMARK_COLOR = "#38BDF8";

const TICKS_PER_SECOND = 120_000;

/**
 * Maps shot changes (seconds of the source) onto timeline ticks for one
 * element and keeps only the ones that land strictly inside the clip.
 *
 * Uses the same source -> timeline conversion as `SplitAtCutsCommand`
 * (`startTime + (seconds * 120_000 - trimStart) / rate`) and snaps to the
 * project frame grid. Pure: no wasm imports, so this stays testable in bun.
 */
export function shotTimesOnTimeline({
	cutSeconds,
	element,
	fps,
}: {
	cutSeconds: number[];
	element: {
		startTime: number;
		duration: number;
		trimStart: number;
		retime?: { rate?: number };
	};
	fps: { numerator: number; denominator: number };
}): number[] {
	const clipStart = element.startTime;
	const clipEnd = element.startTime + element.duration;
	const rate = element.retime?.rate ?? 1;
	const times: number[] = [];

	for (const seconds of cutSeconds) {
		const ticks = snapTicksToFrame({
			ticks:
				clipStart + (seconds * TICKS_PER_SECOND - element.trimStart) / rate,
			fps,
		});

		if (ticks <= clipStart || ticks >= clipEnd) continue;
		times.push(ticks);
	}

	// Two cuts can snap to the same frame, so collapse duplicates.
	return Array.from(new Set(times)).sort((a, b) => a - b);
}
