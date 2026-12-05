import { mediaTime, type MediaTime } from "@/wasm";
import type { PlannedElementMove } from "@/timeline/group-move/types";

/**
 * Plans moves that close the empty gaps on one track, keeping the clips in
 * order and never pushing a clip later than it already sits.
 *
 * Clips are sorted by start time (input order breaks ties), then a cursor
 * walks the track. A clip that starts after the cursor slides back to it; a
 * clip that starts before the cursor (an overlap) stays put. The cursor always
 * advances to the end of the clip's final position, so overlapping clips are
 * left exactly where they are.
 */
export function planCloseGaps({
	trackId,
	elements,
}: {
	trackId: string;
	elements: readonly {
		id: string;
		startTime: MediaTime;
		duration: MediaTime;
	}[];
}): PlannedElementMove[] {
	const sorted = [...elements].sort((a, b) => a.startTime - b.startTime);
	const moves: PlannedElementMove[] = [];
	let cursor = 0;

	for (const element of sorted) {
		const target = element.startTime > cursor ? cursor : element.startTime;
		if (target !== element.startTime) {
			moves.push({
				sourceTrackId: trackId,
				targetTrackId: trackId,
				elementId: element.id,
				newStartTime: mediaTime({ ticks: target }),
			});
		}
		cursor = Math.max(cursor, target + element.duration);
	}

	return moves;
}
