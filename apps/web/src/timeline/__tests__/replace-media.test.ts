import { describe, expect, test } from "bun:test";
import type { Effect } from "@/effects/types";
import type { MediaAsset } from "@/media/types";
import {
	REPLACE_REFUSAL_MESSAGES,
	replacementPatch,
	type ReplaceRefusal,
} from "@/timeline/replace-media";
import type { ImageElement, VideoElement } from "@/timeline/types";
import { mediaTime, TICKS_PER_SECOND, ZERO_MEDIA_TIME } from "@/wasm";

const FIVE_SECONDS = mediaTime({ ticks: 5 * TICKS_PER_SECOND });
const TWO_SECONDS = mediaTime({ ticks: 2 * TICKS_PER_SECOND });
const THREE_SECONDS = mediaTime({ ticks: 3 * TICKS_PER_SECOND });

function buildEffect(): Effect {
	return {
		id: "effect-1",
		type: "brightness",
		params: { amount: 0.2 },
		enabled: true,
	};
}

function buildVideoElement(
	overrides: Partial<VideoElement> = {},
): VideoElement {
	return {
		id: "video-1",
		type: "video",
		name: "Old clip",
		mediaId: "media-old",
		startTime: TWO_SECONDS,
		duration: FIVE_SECONDS,
		trimStart: ZERO_MEDIA_TIME,
		trimEnd: ZERO_MEDIA_TIME,
		params: { opacity: 0.5 },
		effects: [buildEffect()],
		...overrides,
	};
}

function buildImageElement(
	overrides: Partial<ImageElement> = {},
): ImageElement {
	return {
		id: "image-1",
		type: "image",
		name: "Old image",
		mediaId: "media-old",
		startTime: TWO_SECONDS,
		duration: FIVE_SECONDS,
		trimStart: ZERO_MEDIA_TIME,
		trimEnd: ZERO_MEDIA_TIME,
		params: { opacity: 0.5 },
		...overrides,
	};
}

function buildAsset({
	overrides,
}: {
	overrides: Partial<MediaAsset>;
}): MediaAsset {
	return {
		id: "media-new",
		name: "New clip.mp4",
		type: "video",
		duration: 10,
		file: new File([], "new.mp4"),
		...overrides,
	};
}

describe("replacementPatch", () => {
	test("keeps the clip length when the new video is longer", () => {
		const result = replacementPatch({
			element: buildVideoElement(),
			asset: buildAsset({ overrides: {} }),
		});

		expect("refused" in result).toBe(false);
		if ("refused" in result) return;

		expect(result.patch).toEqual({
			mediaId: "media-new",
			name: "New clip.mp4",
			duration: FIVE_SECONDS,
			trimStart: ZERO_MEDIA_TIME,
			trimEnd: FIVE_SECONDS,
			sourceDuration: mediaTime({ ticks: 10 * TICKS_PER_SECOND }),
		});
		expect(Object.keys(result.patch).sort()).toEqual([
			"duration",
			"mediaId",
			"name",
			"sourceDuration",
			"trimEnd",
			"trimStart",
		]);
	});

	test("shortens the clip when the new video is shorter", () => {
		const result = replacementPatch({
			element: buildVideoElement(),
			asset: buildAsset({
				overrides: { name: "Short clip.mp4", duration: 3 },
			}),
		});

		expect("refused" in result).toBe(false);
		if ("refused" in result) return;

		expect(result.patch).toEqual({
			mediaId: "media-new",
			name: "Short clip.mp4",
			duration: THREE_SECONDS,
			trimStart: ZERO_MEDIA_TIME,
			trimEnd: ZERO_MEDIA_TIME,
			sourceDuration: THREE_SECONDS,
		});
	});

	test("only swaps source fields when replacing an image", () => {
		const result = replacementPatch({
			element: buildImageElement(),
			asset: buildAsset({
				overrides: {
					id: "image-new",
					name: "New image.png",
					type: "image",
					duration: undefined,
				},
			}),
		});

		expect("refused" in result).toBe(false);
		if ("refused" in result) return;

		expect(result.patch).toEqual({
			mediaId: "image-new",
			name: "New image.png",
		});
	});

	test("refuses a video clip replaced by an image", () => {
		const result = replacementPatch({
			element: buildVideoElement(),
			asset: buildAsset({
				overrides: { type: "image", duration: undefined },
			}),
		});

		expect(result).toEqual({ refused: "different-kind" });
	});

	test("refuses an image clip replaced by a video", () => {
		const result = replacementPatch({
			element: buildImageElement(),
			asset: buildAsset({ overrides: {} }),
		});

		expect(result).toEqual({ refused: "different-kind" });
	});

	test("refuses a retimed video clip", () => {
		const result = replacementPatch({
			element: buildVideoElement({ retime: { rate: 2 } }),
			asset: buildAsset({ overrides: {} }),
		});

		expect(result).toEqual({ refused: "speed-changed" });
	});

	test("refuses a video asset with unknown length", () => {
		const result = replacementPatch({
			element: buildVideoElement(),
			asset: buildAsset({ overrides: { duration: undefined } }),
		});

		expect(result).toEqual({ refused: "unknown-length" });
	});

	test("every refusal explains itself", () => {
		const refusals: ReplaceRefusal[] = [
			"different-kind",
			"unknown-length",
			"speed-changed",
		];

		for (const refusal of refusals) {
			expect(REPLACE_REFUSAL_MESSAGES[refusal].length).toBeGreaterThan(0);
		}
	});
});
