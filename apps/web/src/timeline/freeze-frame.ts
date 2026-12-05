import { isRetimableElement, type TimelineElement } from "@/timeline";
import { getSourceTimeAtClipTime } from "@/retime";
import { TICKS_PER_SECOND, type MediaTime } from "@/wasm";

/** A 3.0 s still, in timeline ticks. */
export const FREEZE_FRAME_TICKS = 360_000;

/** The hold lengths the freeze picker offers, in the order it shows them. */
export const FREEZE_LENGTH_SECONDS = [1, 2, 3, 5] as const;

export type FreezeSeconds = (typeof FREEZE_LENGTH_SECONDS)[number];

/** The hold the picker starts on: the same 3 s still freeze frames always used. */
export const DEFAULT_FREEZE_SECONDS = 3;

/** The parts of `Storage` a saved hold length needs; a fake object in tests has only these two. */
export type FreezeStorage = Pick<Storage, "getItem" | "setItem">;

const STORAGE_KEY = "vep.freeze-seconds.v1";

function isFreezeSeconds(value: unknown): value is FreezeSeconds {
	return FREEZE_LENGTH_SECONDS.some((seconds) => seconds === value);
}

/** The still's length in ticks; anything the picker does not offer falls back to 3 s. */
export function freezeTicksFor({ seconds }: { seconds: number }): number {
	return isFreezeSeconds(seconds)
		? seconds * TICKS_PER_SECOND
		: FREEZE_FRAME_TICKS;
}

/** Reads the saved hold length; missing or unreadable data reads as 3 s and never throws. */
export function loadFreezeSeconds({
	storage = globalThis.localStorage,
}: {
	storage?: FreezeStorage;
} = {}): number {
	try {
		const parsed = Number(storage.getItem(STORAGE_KEY));
		return isFreezeSeconds(parsed) ? parsed : DEFAULT_FREEZE_SECONDS;
	} catch {
		return DEFAULT_FREEZE_SECONDS;
	}
}

/** Writes the picked hold length; a full or disabled storage leaves the picker working. */
export function saveFreezeSeconds({
	seconds,
	storage = globalThis.localStorage,
}: {
	seconds: FreezeSeconds;
	storage?: FreezeStorage;
}): void {
	try {
		storage.setItem(STORAGE_KEY, String(seconds));
	} catch {
		// storage can be full or disabled; the picked length still works for this session.
	}
}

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
