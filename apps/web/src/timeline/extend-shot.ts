import type { TimelineElement } from "@/timeline";
import {
	addMediaTime,
	maxMediaTime,
	mediaTime,
	subMediaTime,
	TICKS_PER_SECOND,
	type MediaTime,
} from "@/wasm";

export type ExtendShotRefusalReason = "not-video";

export type ExtendShotPlan =
	| { ok: true; frameTime: MediaTime; insertAt: MediaTime }
	| { ok: false; reason: ExtendShotRefusalReason };

/**
 * Works out where the held last frame goes: the still starts at the clip's end
 * and shows the clip's final frame. Only a video clip can be extended.
 */
export function planExtendShot({
	element,
	fps,
}: {
	element: TimelineElement;
	fps: number;
}): ExtendShotPlan {
	if (element.type !== "video") {
		return { ok: false, reason: "not-video" };
	}

	const frameTicks = mediaTime({
		ticks: Math.round(TICKS_PER_SECOND / fps),
	});
	const insertAt = addMediaTime({
		a: element.startTime,
		b: element.duration,
	});
	const frameTime = maxMediaTime({
		a: element.startTime,
		b: subMediaTime({ a: insertAt, b: frameTicks }),
	});

	return { ok: true, frameTime, insertAt };
}

export const EXTEND_REFUSALS: Record<
	ExtendShotRefusalReason | "no-selection",
	string
> = {
	"not-video": "Only a video clip can be extended.",
	"no-selection": "Select one video clip to extend.",
};
