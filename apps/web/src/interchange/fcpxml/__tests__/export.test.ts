import { describe, expect, test } from "bun:test";
/* eslint-disable opencut/prefer-object-params -- test fixtures read best with positional shorthand. */
import type { TProject } from "@/project/types";
import type {
	AudioElement,
	AudioTrack,
	Bookmark,
	ImageElement,
	TextElement,
	TScene,
	UploadAudioElement,
	VideoElement,
	VideoTrack,
} from "@/timeline/types";
import type { Transition } from "@/transitions/types";
import type { MediaTime } from "@/wasm";
import type { FcpxmlMediaAsset } from "../export";
import { exportSceneToFcpxml } from "../export";
import { checkXml } from "./xml-check";

const S = 120_000;
// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- MediaTime is a plain number at runtime.
const mt = (value: number): MediaTime => value as MediaTime;

const MEDIA: FcpxmlMediaAsset[] = [
	{ id: "media-1", name: "clip.mp4", type: "video" },
	{ id: "audio-1", name: "music.mp3", type: "audio" },
];

const project = (fps = { numerator: 30, denominator: 1 }): TProject => ({
	metadata: {
		id: "project-1",
		name: "Launch",
		duration: mt(0),
		createdAt: new Date(0),
		updatedAt: new Date(0),
	},
	scenes: [],
	currentSceneId: "scene-1",
	settings: {
		fps,
		canvasSize: { width: 1920, height: 1080 },
		background: { type: "color", color: "#000000" },
	},
	version: 1,
});

const video = (
	id: string,
	startSec: number,
	durationSec: number,
	extra: Partial<VideoElement> = {},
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
	...extra,
});

const image = (
	id: string,
	startSec: number,
	durationSec: number,
): ImageElement => ({
	id,
	name: id,
	type: "image",
	mediaId: "media-1",
	startTime: mt(startSec * S),
	duration: mt(durationSec * S),
	trimStart: mt(0),
	trimEnd: mt(0),
	params: {},
});

const videoTrack = (
	name: string,
	elements: (VideoElement | ImageElement)[],
): VideoTrack => ({
	id: `track-${name}`,
	name,
	type: "video",
	elements,
	muted: false,
	hidden: false,
});

const audioElement = (
	id: string,
	startSec: number,
	durationSec: number,
): UploadAudioElement => ({
	id,
	name: id,
	type: "audio",
	sourceType: "upload",
	mediaId: "audio-1",
	startTime: mt(startSec * S),
	duration: mt(durationSec * S),
	trimStart: mt(0),
	trimEnd: mt(0),
	params: {},
});

const audioTrack = (name: string, elements: AudioElement[]): AudioTrack => ({
	id: `track-${name}`,
	name,
	type: "audio",
	elements,
	muted: false,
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
	main = [],
	overlay = [],
	audio = [],
	bookmarks = [],
}: {
	main?: (VideoElement | ImageElement)[];
	overlay?: TScene["tracks"]["overlay"];
	audio?: AudioTrack[];
	bookmarks?: Bookmark[];
}): TScene => ({
	id: "scene-1",
	name: "Scene 1",
	isMain: true,
	tracks: {
		main: videoTrack("Main", main),
		overlay,
		audio,
	},
	bookmarks,
	createdAt: new Date(0),
	updatedAt: new Date(0),
});

const exportScene = ({
	main = [],
	overlay = [],
	audio = [],
	bookmarks = [],
	mediaAssets = MEDIA,
	fps,
}: {
	main?: (VideoElement | ImageElement)[];
	overlay?: TScene["tracks"]["overlay"];
	audio?: AudioTrack[];
	bookmarks?: Bookmark[];
	mediaAssets?: FcpxmlMediaAsset[];
	fps?: { numerator: number; denominator: number };
}) =>
	exportSceneToFcpxml({
		project: project(fps),
		scene: scene({ main, overlay, audio, bookmarks }),
		mediaAssets,
	});

function only(name: string, xml: string): ReturnType<typeof checkXml>["root"] {
	const element = checkXml(xml).elements.find((item) => item.name === name);
	if (!element) throw new Error(`no <${name}> in the document`);
	return element;
}

const fade = (durationSec: number, isOverlap = false): Transition => ({
	id: "transition-1",
	presetId: "fade",
	duration: mt(durationSec * S),
	isOverlap,
});

describe("exportSceneToFcpxml spine", () => {
	test("fills the hole between clips with a gap", () => {
		const { xml } = exportScene({
			main: [video("A", 0, 2), video("B", 3, 2)],
		});
		const spine = only("spine", xml);

		expect(spine.children.map((child) => child.name)).toEqual([
			"asset-clip",
			"gap",
			"asset-clip",
		]);
		expect(spine.children[1]?.attributes).toMatchObject({
			offset: "2s",
			duration: "1s",
		});
		expect(spine.children[2]?.attributes.offset).toBe("3s");
		expect(only("sequence", xml).attributes.duration).toBe("5s");
	});

	test("writes the trim in point as the clip start", () => {
		const { xml } = exportScene({
			main: [video("A", 0, 2, { trimStart: mt(S) })],
		});

		expect(only("spine", xml).children[0]?.attributes.start).toBe("1s");
	});

	test("puts a transition between the two clips", () => {
		const { xml } = exportScene({
			main: [video("A", 0, 2, { transitionOut: fade(1) }), video("B", 2, 2)],
		});
		const spine = only("spine", xml);

		expect(spine.children.map((child) => child.name)).toEqual([
			"asset-clip",
			"transition",
			"asset-clip",
		]);
		expect(spine.children[1]?.attributes).toMatchObject({
			name: "fade",
			offset: "3/2s",
			duration: "1s",
		});
		expect(spine.children[2]?.attributes.offset).toBe("2s");
	});
});

describe("exportSceneToFcpxml lanes", () => {
	test("anchors an overlay inside its parent clip with a positive lane", () => {
		const { xml } = exportScene({
			main: [video("A", 0, 2, { trimStart: mt(0.5 * S) })],
			overlay: [videoTrack("Top", [video("E", 1, 1)])],
		});
		const parent = only("spine", xml).children[0];

		expect(parent?.children).toHaveLength(1);
		expect(parent?.children[0]?.attributes).toMatchObject({
			name: "E",
			lane: "1",
			offset: "3/2s",
		});
	});

	test("stacks overlays top first and audio below the spine", () => {
		const { xml } = exportScene({
			main: [video("A", 0, 2)],
			overlay: [
				videoTrack("Top", [video("E", 0, 1)]),
				videoTrack("Middle", [video("F", 0, 1)]),
			],
			audio: [audioTrack("Music", [audioElement("M", 0, 1)])],
		});
		const parent = only("spine", xml).children[0];

		expect(parent?.children.map((child) => child.attributes.lane)).toEqual([
			"2",
			"1",
			"-1",
		]);
	});

	test("extends the spine with a gap and anchors a late overlay to it", () => {
		const { xml } = exportScene({
			main: [video("A", 0, 2), video("B", 3, 2)],
			overlay: [videoTrack("Top", [video("E", 6, 1)])],
		});
		const spine = only("spine", xml);

		expect(spine.children.map((child) => child.name)).toEqual([
			"asset-clip",
			"gap",
			"asset-clip",
			"gap",
		]);
		const trailing = spine.children[3];
		expect(trailing?.attributes).toMatchObject({
			offset: "5s",
			duration: "2s",
		});
		expect(trailing?.children[0]?.attributes).toMatchObject({
			name: "E",
			lane: "1",
			offset: "1s",
		});
		expect(only("sequence", xml).attributes.duration).toBe("7s");
	});
});

describe("exportSceneToFcpxml unsupported content", () => {
	test("skips text and warns once", () => {
		const { xml, warnings } = exportScene({
			overlay: [
				{
					id: "track-text",
					name: "Text",
					type: "text",
					elements: [textElement()],
					hidden: false,
				},
			],
		});

		expect(xml).not.toContain("Title");
		expect(warnings).toContain(
			'Skipped text element "Title" at 0s: not supported in FCPXML export yet.',
		);
	});

	test("skips library audio with a warning", () => {
		const { warnings } = exportScene({
			audio: [
				audioTrack("Library", [
					{
						id: "library-1",
						name: "Bed",
						type: "audio",
						sourceType: "library",
						sourceUrl: "https://example.com/bed.mp3",
						startTime: mt(0),
						duration: mt(S),
						trimStart: mt(0),
						trimEnd: mt(0),
						params: {},
					},
				]),
			],
		});

		expect(warnings).toContain(
			'Skipped audio element "Bed" at 0s: not supported in FCPXML export yet.',
		);
	});

	test("exports a retimed clip without speed and warns", () => {
		const { xml, warnings } = exportScene({
			main: [video("A", 0, 2, { retime: { rate: 2 } })],
		});

		expect(warnings).toContain('Speed change on "A" not exported yet.');
		expect(only("spine", xml).children[0]?.attributes.duration).toBe("2s");
	});
});

describe("exportSceneToFcpxml resources", () => {
	test("escapes the asset name and percent-encodes the media URL", () => {
		const { xml } = exportScene({
			main: [video("A", 0, 2)],
			mediaAssets: [{ id: "media-1", name: "My Clip & Co.mp4", type: "video" }],
		});

		expect(xml).toContain('src="./Media/My%20Clip%20%26%20Co.mp4"');
		expect(xml).toContain('name="My Clip &amp; Co.mp4"');
		expect(only("media-rep", xml).attributes.kind).toBe("original-media");
	});

	test("emits one asset per used media, in first-use order", () => {
		const { xml } = exportScene({
			main: [video("A", 0, 2)],
			audio: [audioTrack("Music", [audioElement("M", 0, 2)])],
		});
		const assets = checkXml(xml).elements.filter(
			(element) => element.name === "asset",
		);

		expect(assets.map((asset) => asset.attributes.id)).toEqual(["r2", "r3"]);
		expect(assets[0]?.attributes).toMatchObject({
			hasVideo: "1",
			hasAudio: "1",
			format: "r1",
		});
		expect(assets[1]?.attributes).toMatchObject({
			hasVideo: "0",
			hasAudio: "1",
		});
		expect(assets[1]?.attributes.format).toBeUndefined();
	});

	test("uses an image as a <video> element", () => {
		const { xml } = exportScene({ main: [image("Still", 0, 2)] });
		const clip = only("spine", xml).children[0];

		expect(clip?.name).toBe("video");
		expect(clip?.attributes).toMatchObject({ name: "Still", start: "0s" });
	});

	test("29.97 fps uses the 1001 timebase for frames and clip length", () => {
		const { xml } = exportScene({
			main: [video("A", 0, 1)],
			fps: { numerator: 30000, denominator: 1001 },
		});

		expect(only("format", xml).attributes.frameDuration).toBe("1001/30000s");
		expect(only("spine", xml).children[0]?.attributes.duration).toBe(
			"1001/1000s",
		);
	});
});

describe("exportSceneToFcpxml markers and header", () => {
	test("a bookmark becomes a marker in the clip that holds it", () => {
		const { xml } = exportScene({
			main: [video("A", 0, 2), video("B", 3, 2)],
			bookmarks: [{ time: mt(4 * S), note: "Hook" }],
		});
		const clipB = only("spine", xml).children[2];

		expect(clipB?.attributes.name).toBe("B");
		expect(clipB?.children).toHaveLength(1);
		expect(clipB?.children[0]?.attributes).toMatchObject({
			value: "Hook",
			start: "1s",
		});
	});

	test("starts with the exact FCPXML 1.10 header", () => {
		const { xml } = exportScene({ main: [video("A", 0, 2)] });

		expect(
			xml.startsWith(
				'<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE fcpxml>\n<fcpxml version="1.10">',
			),
		).toBe(true);
		expect(checkXml(xml).root.attributes.version).toBe("1.10");
	});
});
