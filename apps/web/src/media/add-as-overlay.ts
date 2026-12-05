import type { InsertElementPlacement } from "@/commands/timeline/element/insert-element";

/** Top of the overlay stack: `SceneTracks` renders as `[...overlay, main, ...audio]`, so index 0 is above the main track. */
const TOP_OVERLAY_TRACK_INDEX = 0;

/**
 * Where a picture-in-picture clip goes: a brand new video track at the top of
 * the overlay stack, which draws above the main track.
 *
 * It cannot be the insert command's `{ mode: "auto" }` placement. Auto takes the
 * first track in `[...overlay, main, ...audio]` with room at the requested time,
 * and the main track has room whenever the playhead sits in a gap or past the
 * last clip — so the same asset would sometimes land on the main track and
 * sometimes on an overlay. Asking for a new track up front is the only way to
 * guarantee the clip never replaces main footage.
 */
export function overlayPlacement(): InsertElementPlacement {
	return {
		mode: "new-overlay-track",
		trackType: "video",
		index: TOP_OVERLAY_TRACK_INDEX,
	};
}
