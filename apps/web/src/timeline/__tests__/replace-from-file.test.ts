import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { EditorCore } from "@/core";
import type { ProcessedMediaAsset } from "@/media/processing";
import type { ImageElement, VideoElement } from "@/timeline/types";
import { REPLACE_REFUSAL_MESSAGES } from "@/timeline/replace-media";
import { BatchCommand } from "@/commands";
import { mediaTime, TICKS_PER_SECOND, ZERO_MEDIA_TIME } from "@/wasm";

const FIVE_SECONDS = mediaTime({ ticks: 5 * TICKS_PER_SECOND });

let processedAssets: ProcessedMediaAsset[] = [];

// The replace flow only reads the processed media; the real processing needs a browser decoder.
mock.module("@/media/processing", () => ({
	processMediaAssets: async () => processedAssets,
}));

const { REPLACE_ACCEPT, replaceElementFromFile } =
	await import("@/timeline/replace-from-file");

function buildVideoElement(): VideoElement {
	return {
		id: "video-1",
		type: "video",
		name: "Old clip",
		mediaId: "media-old",
		startTime: ZERO_MEDIA_TIME,
		duration: FIVE_SECONDS,
		trimStart: ZERO_MEDIA_TIME,
		trimEnd: ZERO_MEDIA_TIME,
		params: { opacity: 1 },
	};
}

function buildImageElement(): ImageElement {
	return {
		id: "image-1",
		type: "image",
		name: "Old image",
		mediaId: "media-old",
		startTime: ZERO_MEDIA_TIME,
		duration: FIVE_SECONDS,
		trimStart: ZERO_MEDIA_TIME,
		trimEnd: ZERO_MEDIA_TIME,
		params: { opacity: 1 },
	};
}

function buildProcessedAsset({
	overrides,
}: {
	overrides: Partial<ProcessedMediaAsset>;
}): ProcessedMediaAsset {
	return {
		name: "New clip.mp4",
		type: "video",
		duration: 3,
		file: new File([], "new.mp4"),
		...overrides,
	};
}

const executed: unknown[] = [];
let hasActiveProject = true;

const fakeEditor = {
	project: {
		getActive: () =>
			hasActiveProject ? { metadata: { id: "project-1" } } : null,
	},
	command: {
		execute: ({ command }: { command: unknown }) => {
			executed.push(command);
		},
	},
};

// The fake implements only the project and command reads this flow makes.
// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
const editor = fakeEditor as unknown as EditorCore;

describe("replaceElementFromFile", () => {
	beforeEach(() => {
		executed.length = 0;
		hasActiveProject = true;
		processedAssets = [];
	});

	test("replaces a video clip with a picked video in one undoable step", async () => {
		processedAssets = [buildProcessedAsset({ overrides: {} })];

		const result = await replaceElementFromFile({
			editor,
			trackId: "track-1",
			element: buildVideoElement(),
			file: new File([], "new.mp4"),
		});

		expect(executed).toHaveLength(1);
		expect(executed[0]).toBeInstanceOf(BatchCommand);
		expect(result).toEqual({ ok: true, name: "New clip.mp4" });
	});

	test("refuses a video clip replaced by an image without adding the file", async () => {
		processedAssets = [
			buildProcessedAsset({
				overrides: {
					name: "New image.png",
					type: "image",
					duration: undefined,
				},
			}),
		];

		const result = await replaceElementFromFile({
			editor,
			trackId: "track-1",
			element: buildVideoElement(),
			file: new File([], "new.png"),
		});

		expect(executed).toHaveLength(0);
		expect(result.ok).toBe(false);
		expect(result).toEqual({
			ok: false,
			message: REPLACE_REFUSAL_MESSAGES["different-kind"],
		});
	});

	test("reports when no project is open", async () => {
		hasActiveProject = false;

		const result = await replaceElementFromFile({
			editor,
			trackId: "track-1",
			element: buildImageElement(),
			file: new File([], "new.png"),
		});

		expect(executed).toHaveLength(0);
		expect(result).toEqual({ ok: false, message: "No project is open" });
	});

	test("reports a file that could not be read", async () => {
		processedAssets = [];

		const result = await replaceElementFromFile({
			editor,
			trackId: "track-1",
			element: buildVideoElement(),
			file: new File([], "broken.mp4"),
		});

		expect(executed).toHaveLength(0);
		expect(result).toEqual({
			ok: false,
			message: "That file could not be read",
		});
	});

	test("accepts videos for video clips and images for image clips", () => {
		expect(REPLACE_ACCEPT.video).toBe("video/*");
		expect(REPLACE_ACCEPT.image).toBe("image/*");
	});
});
