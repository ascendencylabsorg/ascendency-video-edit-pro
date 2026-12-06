import { expect, test } from "bun:test";
import type { ImageElement, TextElement, VideoElement } from "@/timeline";
import { EXTEND_REFUSALS, planExtendShot } from "@/timeline/extend-shot";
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
		trimStart: mediaTime({ ticks: 0 }),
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

function textElement(): TextElement {
	return {
		id: "text",
		type: "text",
		name: "Title",
		startTime: mediaTime({ ticks: 0 }),
		duration: mediaTime({ ticks: s }),
		trimStart: mediaTime({ ticks: 0 }),
		trimEnd: mediaTime({ ticks: 0 }),
		params: { content: "Title", fontSize: 15, color: "#ffffff" },
	};
}

test("a 30 fps clip is extended at its end, holding its last frame", () => {
	const plan = planExtendShot({
		element: videoElement(),
		fps: 30,
	});

	expect(plan).toEqual({
		ok: true,
		insertAt: mediaTime({ ticks: 720_000 }),
		frameTime: mediaTime({ ticks: 716_000 }),
	});
});

test("the held frame follows the project frame rate", () => {
	const plan = planExtendShot({
		element: videoElement(),
		fps: 25,
	});

	expect(plan).toEqual({
		ok: true,
		insertAt: mediaTime({ ticks: 720_000 }),
		frameTime: mediaTime({ ticks: 715_200 }),
	});
});

test("a clip shorter than one frame holds its first frame", () => {
	const plan = planExtendShot({
		element: videoElement({
			overrides: {
				startTime: mediaTime({ ticks: 0 }),
				duration: mediaTime({ ticks: 4_000 }),
			},
		}),
		fps: 30,
	});

	expect(plan).toEqual({
		ok: true,
		insertAt: mediaTime({ ticks: 4_000 }),
		frameTime: mediaTime({ ticks: 0 }),
	});
});

test("only video clips can be extended", () => {
	for (const element of [imageElement(), textElement()]) {
		expect(planExtendShot({ element, fps: 30 })).toEqual({
			ok: false,
			reason: "not-video",
		});
	}
});

test("every refusal has a message a person can act on", () => {
	expect(EXTEND_REFUSALS).toEqual({
		"no-selection": "Select one video clip to extend.",
		"not-video": "Only a video clip can be extended.",
	});
});
