import { describe, expect, test } from "bun:test";
/* eslint-disable opencut/prefer-object-params -- fixtures read best positionally. */
import { readFileSync } from "node:fs";
// Registers the wasm-bindgen loader plugin that `apps/web/bunfig.toml` applies when tests run from
// the app directory. This suite runs from the repo root, so it installs the same preload itself.
import "../../../../test/wasm-preload";
import type { TProject } from "@/project/types";
import type {
	AudioTrack,
	TextElement,
	TScene,
	UploadAudioElement,
	VideoElement,
	VideoTrack,
} from "@/timeline/types";
import type { Transition } from "@/transitions/types";
import type { MediaTime } from "@/wasm";
import { exportSceneToOtio } from "../export";
import type { ImportMediaAsset } from "../import";
import type { OtioTimeline } from "../types";
import { parseOtio } from "../validate";

// `import.ts` reaches `opencut-wasm` through the timeline element builders, so it is loaded after
// the preload above has registered rather than through a static import.
const { importOtioTimeline } = await import("../import");
// Same preload reasoning: `media-time` pulls its helpers straight out of `opencut-wasm`.
const { mediaTime } = await import("@/wasm/media-time");

const S = 120_000;
const mt = (seconds: number): MediaTime => mediaTime({ ticks: seconds * S });

const fixtureText = readFileSync(
	new URL("./fixtures/simple.otio", import.meta.url),
	"utf8",
);

const ASSETS: ImportMediaAsset[] = [
	{ id: "media-a", name: "A.mp4", type: "video" },
	{ id: "media-b", name: "B.mov", type: "video" },
	{ id: "media-music", name: "music.wav", type: "audio" },
];

function makeIds(): () => string {
	let next = 0;
	return () => `id-${++next}`;
}

const parseFixture = (): OtioTimeline => {
	const result = parseOtio(fixtureText);
	if (!result.ok) throw new Error(result.error);
	return result.timeline;
};

const importFixture = (mediaAssets: ImportMediaAsset[]) =>
	importOtioTimeline({
		timeline: parseFixture(),
		mediaAssets,
		makeId: makeIds(),
	});

// ---------------------------------------------------------------- helpers

const range = (startSec: number, durationSec: number) => ({
	OTIO_SCHEMA: "TimeRange.1" as const,
	start_time: {
		OTIO_SCHEMA: "RationalTime.1" as const,
		value: startSec * 24,
		rate: 24,
	},
	duration: {
		OTIO_SCHEMA: "RationalTime.1" as const,
		value: durationSec * 24,
		rate: 24,
	},
});

const external = (name: string) => ({
	OTIO_SCHEMA: "ExternalReference.1" as const,
	name,
	target_url: `file:///Volumes/Media/${name}`,
	available_range: null,
	available_image_bounds: null,
	metadata: {},
});

const clipOf = ({
	name,
	startSec = 0,
	durationSec,
	effects = [] as unknown[],
	metadata = {} as Record<string, unknown>,
	reference = external(name),
}: {
	name: string;
	startSec?: number;
	durationSec: number;
	effects?: unknown[];
	metadata?: Record<string, unknown>;
	reference?: unknown;
}) => ({
	OTIO_SCHEMA: "Clip.2" as const,
	name,
	source_range: range(startSec, durationSec),
	media_references: { DEFAULT_MEDIA: reference },
	active_media_reference_key: "DEFAULT_MEDIA",
	effects,
	markers: [],
	enabled: true,
	metadata,
});

const trackOf = (
	children: unknown[],
	{ name = "V1", kind = "Video" as string, enabled = true } = {},
) => ({
	OTIO_SCHEMA: "Track.1" as const,
	name,
	kind,
	source_range: null,
	effects: [],
	markers: [],
	enabled,
	metadata: {},
	children,
});

const timelineOf = ({
	tracks,
	name = "Untitled",
}: {
	tracks: unknown[];
	name?: string;
}): OtioTimeline =>
	// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- test fixtures are OTIO documents by construction.
	({
		OTIO_SCHEMA: "Timeline.1",
		name,
		global_start_time: null,
		metadata: {},
		tracks: {
			OTIO_SCHEMA: "Stack.1",
			name: "tracks",
			source_range: null,
			effects: [],
			markers: [],
			enabled: true,
			metadata: {},
			children: tracks,
		},
	}) as unknown as OtioTimeline;

describe("importOtioTimeline", () => {
	test("imports the hand-written fixture", () => {
		const { scene, warnings, unmatched } = importFixture(ASSETS);

		expect(warnings).toEqual([]);
		expect(unmatched).toEqual([]);
		expect(scene.name).toBe("Simple Cut");
		expect(scene.isMain).toBe(false);
		expect(scene.tracks.overlay).toEqual([]);

		const elements = scene.tracks.main.elements;
		expect(elements).toHaveLength(2);
		expect(elements[0]).toMatchObject({
			type: "video",
			mediaId: "media-a",
			name: "A.mp4",
			startTime: 0,
			duration: 2 * S,
			trimStart: 1 * S,
			trimEnd: 0,
		});
		expect(elements[1]).toMatchObject({
			type: "video",
			mediaId: "media-b",
			startTime: 3 * S,
			duration: 2 * S,
			trimStart: 0,
		});

		expect(scene.tracks.audio).toHaveLength(1);
		expect(scene.tracks.audio[0]?.elements[0]).toMatchObject({
			type: "audio",
			sourceType: "upload",
			mediaId: "media-music",
			startTime: 0,
			duration: 4 * S,
		});
	});

	test("reports media it cannot match and keeps the gap", () => {
		const { scene, unmatched } = importFixture(
			ASSETS.filter((asset) => asset.name !== "B.mov"),
		);

		expect(unmatched).toEqual(["file:///Volumes/Media/B.mov"]);
		expect(scene.tracks.main.elements).toHaveLength(1);
		expect(scene.tracks.main.elements[0]?.name).toBe("A.mp4");
	});

	test("matches a target_url by decoded basename, ignoring case", () => {
		const { scene, unmatched } = importOtioTimeline({
			timeline: timelineOf({
				tracks: [
					trackOf([
						clipOf({
							name: "A",
							durationSec: 1,
							reference: {
								...external("My%20Clip.MP4"),
								target_url: "file:///Users/someone/Footage/My%20Clip.MP4",
							},
						}),
					]),
				],
			}),
			mediaAssets: [{ id: "media-1", name: "my clip.mp4", type: "video" }],
			makeId: makeIds(),
		});

		expect(unmatched).toEqual([]);
		expect(scene.tracks.main.elements[0]).toMatchObject({
			type: "video",
			mediaId: "media-1",
		});
	});

	test("retimes a LinearTimeWarp clip", () => {
		const { scene } = importOtioTimeline({
			timeline: timelineOf({
				tracks: [
					trackOf([
						clipOf({
							name: "A.mp4",
							durationSec: 4,
							effects: [
								{
									OTIO_SCHEMA: "LinearTimeWarp.1",
									name: "",
									effect_name: "LinearTimeWarp",
									time_scalar: 2,
									enabled: true,
									metadata: {},
								},
							],
						}),
					]),
				],
			}),
			mediaAssets: ASSETS,
			makeId: makeIds(),
		});

		expect(scene.tracks.main.elements[0]).toMatchObject({
			type: "video",
			startTime: 0,
			duration: 2 * S,
			retime: { rate: 2 },
		});
	});

	test("skips audio on a video track with a warning", () => {
		const { scene, warnings } = importOtioTimeline({
			timeline: timelineOf({
				tracks: [trackOf([clipOf({ name: "music.wav", durationSec: 1 })])],
			}),
			mediaAssets: ASSETS,
			makeId: makeIds(),
		});

		expect(scene.tracks.main.elements).toEqual([]);
		expect(warnings).toEqual([
			'Skipped audio clip "music.wav" on a video track; it needs an audio track.',
		]);
	});

	test("restores the exported element type over the matched asset type", () => {
		const { scene, warnings } = importOtioTimeline({
			timeline: timelineOf({
				tracks: [
					trackOf([
						clipOf({
							name: "A.mp4",
							durationSec: 1,
							metadata: {
								ascendency: { elementId: "e1", type: "image", params: {} },
							},
						}),
					]),
					trackOf(
						[
							clipOf({
								name: "A.mp4",
								durationSec: 1,
								metadata: {
									ascendency: { elementId: "e2", type: "video", params: {} },
								},
							}),
						],
						{ name: "A1", kind: "Audio" },
					),
				],
			}),
			mediaAssets: [{ id: "media-1", name: "A.mp4", type: "video" }],
			makeId: makeIds(),
		});

		expect(warnings).toEqual([]);
		expect(scene.tracks.main.elements[0]).toMatchObject({
			type: "image",
			mediaId: "media-1",
		});
		expect(scene.tracks.audio[0]?.elements[0]).toMatchObject({
			type: "audio",
			mediaId: "media-1",
		});
	});

	test("skips a track of an unknown kind with a warning", () => {
		const { warnings } = importOtioTimeline({
			timeline: timelineOf({
				tracks: [
					trackOf([], { name: "Subtitles", kind: "Subtitle" }),
					trackOf([clipOf({ name: "A.mp4", durationSec: 1 })]),
				],
			}),
			mediaAssets: ASSETS,
			makeId: makeIds(),
		});

		expect(warnings).toEqual([
			'Skipped a track of an unknown kind ("Subtitle") named "Subtitles".',
		]);
	});

	test("turns a Text generator into a text element", () => {
		const { scene } = importOtioTimeline({
			timeline: timelineOf({
				tracks: [
					trackOf([clipOf({ name: "A.mp4", durationSec: 2 })]),
					trackOf(
						[
							clipOf({
								name: "Title",
								durationSec: 1,
								reference: {
									OTIO_SCHEMA: "GeneratorReference.1",
									name: "Title",
									generator_kind: "Text",
									parameters: { content: "Hello" },
									available_range: null,
									available_image_bounds: null,
									metadata: {},
								},
							}),
						],
						{ name: "Text" },
					),
				],
			}),
			mediaAssets: ASSETS,
			makeId: makeIds(),
		});

		const overlay = scene.tracks.overlay[0];
		expect(overlay?.type).toBe("text");
		expect(overlay?.elements[0]).toMatchObject({
			type: "text",
			startTime: 0,
			duration: 1 * S,
			params: { content: "Hello" },
		});
	});

	test("a stack marker becomes a bookmark", () => {
		const timeline = timelineOf({ tracks: [] });
		timeline.tracks.markers.push({
			OTIO_SCHEMA: "Marker.2",
			name: "Hook",
			marked_range: range(4, 0),
			color: "RED",
			metadata: {},
		});

		const { scene } = importOtioTimeline({
			timeline,
			mediaAssets: ASSETS,
			makeId: makeIds(),
		});

		expect(scene.bookmarks).toEqual([{ time: mt(4), note: "Hook" }]);
	});
});

// ------------------------------------------------------------ round trip

const project = (): TProject => ({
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
		fps: { numerator: 24, denominator: 1 },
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
	startTime: mt(startSec),
	duration: mt(durationSec),
	trimStart: mt(0),
	trimEnd: mt(0),
	params: {},
	...extra,
});

const videoTrack = (name: string, elements: VideoElement[]): VideoTrack => ({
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
	mediaId: "media-2",
	startTime: mt(startSec),
	duration: mt(durationSec),
	trimStart: mt(0),
	trimEnd: mt(0),
	params: {},
});

const audioTrack = (name: string, elements: AudioTrack["elements"]) =>
	({
		id: `track-${name}`,
		name,
		type: "audio",
		elements,
		muted: false,
	}) as AudioTrack;

const textElement = (content: string): TextElement => ({
	id: "text-1",
	name: "Title",
	type: "text",
	startTime: mt(0),
	duration: mt(2),
	trimStart: mt(0),
	trimEnd: mt(0),
	params: { content },
});

const fade = (durationSec: number): Transition => ({
	id: "transition-1",
	presetId: "fade",
	duration: mt(durationSec),
	isOverlap: false,
});

const roundTripScene = (): TScene => ({
	id: "scene-1",
	name: "Scene 1",
	isMain: false,
	tracks: {
		main: videoTrack("Main", [
			video("A", 0, 2, {
				trimStart: mt(1),
				retime: { rate: 2 },
				transitionOut: fade(1),
			}),
			video("B", 2, 2),
		]),
		overlay: [
			{
				id: "track-text",
				name: "Text",
				type: "text",
				elements: [textElement("Hello")],
				hidden: false,
			},
		],
		audio: [audioTrack("Music", [audioElement("M", 0, 4)])],
	},
	bookmarks: [{ time: mt(4), note: "Hook" }],
	createdAt: new Date(0),
	updatedAt: new Date(0),
});

describe("export then import", () => {
	const assets: ImportMediaAsset[] = [
		{ id: "media-1", name: "clip.mp4", type: "video" },
		{ id: "media-2", name: "music.wav", type: "audio" },
	];

	const roundTrip = () => {
		const exported = exportSceneToOtio({
			project: project(),
			scene: roundTripScene(),
			mediaAssets: [
				{ id: "media-1", name: "clip.mp4" },
				{ id: "media-2", name: "music.wav" },
			],
		});
		const text = JSON.stringify(JSON.parse(JSON.stringify(exported)));
		const parsed = parseOtio(text);
		if (!parsed.ok) throw new Error(parsed.error);
		return importOtioTimeline({
			timeline: parsed.timeline,
			mediaAssets: assets,
			makeId: makeIds(),
		});
	};

	test("restores elements, transitions, text and bookmarks", () => {
		const { scene, unmatched, warnings } = roundTrip();

		expect(unmatched).toEqual([]);
		expect(warnings).toEqual([]);

		const [first, second] = scene.tracks.main.elements;
		expect(first).toMatchObject({
			type: "video",
			name: "A",
			startTime: 0,
			duration: 2 * S,
			trimStart: 1 * S,
			retime: { rate: 2 },
			transitionOut: { presetId: "fade", duration: 1 * S },
		});
		expect(second).toMatchObject({
			type: "video",
			name: "B",
			startTime: 2 * S,
			duration: 2 * S,
			trimStart: 0,
		});
		expect(second?.transitionOut).toBeUndefined();

		const overlay = scene.tracks.overlay[0];
		expect(overlay?.type).toBe("text");
		expect(overlay?.elements[0]).toMatchObject({
			type: "text",
			startTime: 0,
			duration: 2 * S,
			params: { content: "Hello" },
		});

		expect(scene.tracks.audio[0]?.elements[0]).toMatchObject({
			type: "audio",
			startTime: 0,
			duration: 4 * S,
		});

		expect(scene.bookmarks).toEqual([{ time: mt(4), note: "Hook" }]);
	});
});
