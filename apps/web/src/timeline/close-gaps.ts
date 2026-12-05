import { mediaTime, type MediaTime } from "@/wasm";
import type { PlannedElementMove } from "@/timeline/group-move/types";
import type { SceneTracks } from "@/timeline/types";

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

/**
 * Plans the moves that close the gaps on every track of a scene: the main
 * track first, then each overlay track in array order, then each audio track
 * in array order.
 *
 * Each track is closed on its own — nothing is aligned across tracks — so the
 * result is simply the per-track plans concatenated.
 */
export function planCloseGapsAllTracks({
	tracks,
}: {
	tracks: SceneTracks;
}): PlannedElementMove[] {
	const allTracks = [tracks.main, ...tracks.overlay, ...tracks.audio];

	return allTracks.flatMap((track) =>
		planCloseGaps({ trackId: track.id, elements: track.elements }),
	);
}
