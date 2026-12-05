import { expect, test } from "bun:test";
import type { ImageElement, VideoElement } from "@/timeline";
import {
	FREEZE_FRAME_TICKS,
	FREEZE_REFUSALS,
	planFreezeFrame,
} from "@/timeline/freeze-frame";
import { mediaTime } from "@/wasm";

const s = 120_000;

function videoElement({
	overrides,
}: {
	overrides?: Partial<VideoElement>;
} = {}): VideoElement {
	return {
		id: "a",
		type: "video",
		name: "Clip",
		mediaId: "media_a",
		startTime: mediaTime({ ticks: s }),
		duration: mediaTime({ ticks: 5 * s }),
		trimStart: mediaTime({ ticks: 2 * s }),
		trimEnd: mediaTime({ ticks: 0 }),
		params: { opacity: 1, volume: 0 },
		...overrides,
	};
}

function imageElement(): ImageElement {
	return {
		id: "still",
		type: "image",
		name: "Still",
		mediaId: "media_still",
		startTime: mediaTime({ ticks: 0 }),
		duration: mediaTime({ ticks: s }),
		trimStart: mediaTime({ ticks: 0 }),
		trimEnd: mediaTime({ ticks: 0 }),
		params: { opacity: 1 },
	};
}

test("a 3 s still is planned at the playhead, mapping 2 s trim plus 2 s in", () => {
	const plan = planFreezeFrame({
		element: videoElement(),
		playheadTime: mediaTime({ ticks: 3 * s }),
	});

	expect(plan).toEqual({ ok: true, splitTime: 360_000, sourceSeconds: 4 });
	expect(FREEZE_FRAME_TICKS).toBe(360_000);
});

test("the source second follows the clip's speed", () => {
	const plan = planFreezeFrame({
		element: videoElement({ overrides: { retime: { rate: 2 } } }),
		playheadTime: mediaTime({ ticks: 3 * s }),
	});

	expect(plan).toEqual({ ok: true, splitTime: 360_000, sourceSeconds: 6 });
});

test("only video clips can be frozen", () => {
	expect(
		planFreezeFrame({
			element: imageElement(),
			playheadTime: mediaTime({ ticks: 60_000 }),
		}),
	).toEqual({ ok: false, reason: "not-video" });
});

test("a playhead on either clip edge is refused", () => {
	expect(
		planFreezeFrame({
			element: videoElement(),
			playheadTime: mediaTime({ ticks: s }),
		}),
	).toEqual({ ok: false, reason: "at-edge" });

	expect(
		planFreezeFrame({
			element: videoElement(),
			playheadTime: mediaTime({ ticks: 6 * s }),
		}),
	).toEqual({ ok: false, reason: "at-edge" });
});

test("a playhead away from the clip is refused", () => {
	expect(
		planFreezeFrame({
			element: videoElement(),
			playheadTime: mediaTime({ ticks: 900_000 }),
		}),
	).toEqual({ ok: false, reason: "outside" });

	expect(
		planFreezeFrame({
			element: videoElement(),
			playheadTime: mediaTime({ ticks: 0 }),
		}),
	).toEqual({ ok: false, reason: "outside" });
});

test("every refusal has a message a person can act on", () => {
	expect(FREEZE_REFUSALS).toEqual({
		"not-video": "Freeze frame works on video clips",
		outside: "Move the playhead over the clip",
		"at-edge": "Move the playhead inside the clip, not on its edge",
		"no-selection": "Select one video clip first",
	});
});
