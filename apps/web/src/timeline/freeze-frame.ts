import { isRetimableElement, type TimelineElement } from "@/timeline";
import { getSourceTimeAtClipTime } from "@/retime";
import { TICKS_PER_SECOND, type MediaTime } from "@/wasm";

/** A 3.0 s still, in timeline ticks. */
export const FREEZE_FRAME_TICKS = 360_000;

export type FreezeFrameRefusalReason = "not-video" | "outside" | "at-edge";

export type FreezeFramePlan =
	| { ok: true; splitTime: number; sourceSeconds: number }
	| { ok: false; reason: FreezeFrameRefusalReason };

/**
 * Works out where a freeze frame would split its clip and which source second
 * the still should show. The playhead must sit strictly inside a video clip;
 * an edge or any other type is refused before anything is decoded.
 */
export function planFreezeFrame({
	element,
	playheadTime,
}: {
	element: TimelineElement;
	playheadTime: MediaTime;
}): FreezeFramePlan {
	if (element.type !== "video") {
		return { ok: false, reason: "not-video" };
	}

	const startTime = element.startTime;
	const endTime = element.startTime + element.duration;

	if (playheadTime === startTime || playheadTime === endTime) {
		return { ok: false, reason: "at-edge" };
	}

	if (playheadTime < startTime || playheadTime > endTime) {
		return { ok: false, reason: "outside" };
	}

	const clipTime = playheadTime - startTime;
	const sourceTime = getSourceTimeAtClipTime({
		clipTime,
		retime: isRetimableElement(element) ? element.retime : undefined,
	});

	return {
		ok: true,
		splitTime: playheadTime,
		sourceSeconds: (element.trimStart + sourceTime) / TICKS_PER_SECOND,
	};
}

export const FREEZE_REFUSALS: Record<
	FreezeFrameRefusalReason | "no-selection",
	string
> = {
	"not-video": "Freeze frame works on video clips",
	outside: "Move the playhead over the clip",
	"at-edge": "Move the playhead inside the clip, not on its edge",
	"no-selection": "Select one video clip first",
};
