import { describe, expect, test } from "bun:test";
/* eslint-disable opencut/prefer-object-params -- test fixtures read best with positional shorthand. */
import type { TProject } from "@/project/types";
import type {
	TextElement,
	TScene,
	VideoElement,
	VideoTrack,
} from "@/timeline/types";
import type { MediaTime } from "@/wasm";
import type { TimelineFileAsset } from "../timeline-file";
import { buildTimelineFile, safeFileBase } from "../timeline-file";

const S = 120_000;
// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- MediaTime is a plain number at runtime.
const mt = (value: number): MediaTime => value as MediaTime;

const MEDIA: TimelineFileAsset[] = [
	{ id: "media-1", name: "clip.mp4", type: "video" },
	{ id: "audio-1", name: "music.mp3", type: "audio" },
];

const project = (name = "Launch"): TProject => ({
	metadata: {
		id: "project-1",
		name,
		duration: mt(0),
		createdAt: new Date(0),
		updatedAt: new Date(0),
	},
	scenes: [],
	currentSceneId: "scene-1",
	settings: {
		fps: { numerator: 30, denominator: 1 },
		canvasSize: { width: 1920, height: 1080 },
		background: { type: "color", color: "#000000" },
	},
	version: 1,
});

const video = (
	id: string,
	startSec: number,
	durationSec: number,
): VideoElement => ({
	id,
	name: id,
	type: "video",
	mediaId: "media-1",
	startTime: mt(startSec * S),
	duration: mt(durationSec * S),
	trimStart: mt(0),
	trimEnd: mt(0),
	params: {},
});

const videoTrack = (name: string, elements: VideoElement[]): VideoTrack => ({
	id: `track-${name}`,
	name,
	type: "video",
	elements,
	muted: false,
	hidden: false,
});

const textElement = (): TextElement => ({
	id: "text-1",
	name: "Title",
	type: "text",
	startTime: mt(0),
	duration: mt(2 * S),
	trimStart: mt(0),
	trimEnd: mt(0),
	params: { content: "Hello" },
});

const scene = ({
	overlay = [],
}: {
	overlay?: TScene["tracks"]["overlay"];
}): TScene => ({
	id: "scene-1",
	name: "Scene 1",
	isMain: true,
	tracks: {
		main: videoTrack("Main", [video("A", 0, 2)]),
		overlay,
		audio: [],
	},
	bookmarks: [],
	createdAt: new Date(0),
	updatedAt: new Date(0),
});

describe("safeFileBase", () => {
	test("replaces characters that break file paths", () => {
		expect(safeFileBase("My Edit: v2/final?")).toBe("My Edit- v2-final-");
	});

	test("falls back to timeline when nothing usable is left", () => {
		expect(safeFileBase("  ..  ")).toBe("timeline");
	});

	test("caps the name at 120 characters", () => {
		expect(safeFileBase("a".repeat(300))).toHaveLength(120);
	});

	test("replaces control characters", () => {
		expect(safeFileBase("a\u0007b")).toBe("a-b");
	});
});

describe("buildTimelineFile", () => {
	test("writes an OTIO document as JSON", () => {
		const file = buildTimelineFile({
			kind: "otio",
			project: project(),
			scene: scene({}),
			mediaAssets: MEDIA,
		});

		expect(file.filename).toBe("Launch.otio");
		expect(file.mimeType).toBe("application/json");
		expect(file.warnings).toEqual([]);
		// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- JSON output is the interchange document itself.
		const timeline = JSON.parse(file.text) as { OTIO_SCHEMA: string };
		expect(timeline.OTIO_SCHEMA.startsWith("Timeline.")).toBe(true);
	});

	test("writes an FCPXML document and reports what it skipped", () => {
		const file = buildTimelineFile({
			kind: "fcpxml",
			project: project(),
			scene: scene({
				overlay: [
					{
						id: "track-text",
						name: "Text",
						type: "text",
						elements: [textElement()],
						hidden: false,
					},
				],
			}),
			mediaAssets: MEDIA,
		});

		expect(file.filename).toBe("Launch.fcpxml");
		expect(file.mimeType).toBe("application/xml");
		expect(file.text.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(
			true,
		);
		expect(file.warnings).toHaveLength(1);
		expect(file.warnings[0]).toContain('Skipped text element "Title"');
	});

	test("drops media assets FCPXML cannot reference", () => {
		const mediaAssets: TimelineFileAsset[] = [
			...MEDIA,
			{ id: "sticker-1", name: "Confetti", type: "sticker" },
		];

		const file = buildTimelineFile({
			kind: "fcpxml",
			project: project(),
			scene: scene({}),
			mediaAssets,
		});

		expect(file.text).not.toContain("Confetti");
		expect(file.warnings).toEqual([]);
	});

	test("writes an EDL document as plain text", () => {
		const file = buildTimelineFile({
			kind: "edl",
			project: project(),
			scene: scene({}),
			mediaAssets: MEDIA,
		});

		expect(file.filename).toBe("Launch.edl");
		expect(file.mimeType).toBe("text/plain");
		expect(file.text.startsWith("TITLE:")).toBe(true);
	});

	test("writes a Premiere / Resolve XML document with a .xml name", () => {
		const file = buildTimelineFile({
			kind: "xmeml",
			project: project(),
			scene: scene({}),
			mediaAssets: MEDIA,
		});

		expect(file.filename).toBe("Launch.xml");
		expect(file.mimeType).toBe("application/xml");
		expect(file.text.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(
			true,
		);
		expect(file.text).toContain('<xmeml version="4">');
	});
});
