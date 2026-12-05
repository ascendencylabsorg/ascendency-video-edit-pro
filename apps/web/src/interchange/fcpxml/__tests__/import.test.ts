import { describe, expect, test } from "bun:test";
/* eslint-disable opencut/prefer-object-params -- test fixtures read best with positional shorthand. */
// Registers the wasm-bindgen loader plugin that `apps/web/bunfig.toml` applies when tests run from
// the app directory. This suite runs from the repo root, so it installs the same preload itself.
import "../../../../test/wasm-preload";
import type { TProject } from "@/project/types";
import type {
	AudioElement,
	AudioTrack,
	Bookmark,
	ImageElement,
	TScene,
	UploadAudioElement,
	VideoElement,
	VideoTrack,
} from "@/timeline/types";
import type { Transition } from "@/transitions/types";
import type { MediaTime } from "@/wasm";
import type { FcpxmlMediaAsset } from "../export";
import { exportSceneToFcpxml } from "../export";

// `import.ts` reaches `opencut-wasm` through the timeline element builders, so it is loaded after
// the preload above has registered rather than through a static import.
const { importFcpxml, parseFcpxmlTime } = await import("../import");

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

const scene = ({
	main,
	overlay = [],
	audio = [],
	bookmarks = [],
}: {
	main: (VideoElement | ImageElement)[];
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

const fade = (durationSec: number): Transition => ({
	id: "transition-1",
	presetId: "fade",
	duration: mt(durationSec * S),
	isOverlap: false,
});

function makeIds(): () => string {
	let next = 0;
	return () => `id-${++next}`;
}

/** C3 export -> C4 import, the round trip this order exists for. */
function roundTrip({
	main,
	overlay = [],
	audio = [],
	bookmarks = [],
	fps,
	mediaAssets = MEDIA,
}: {
	main: (VideoElement | ImageElement)[];
	overlay?: TScene["tracks"]["overlay"];
	audio?: AudioTrack[];
	bookmarks?: Bookmark[];
	fps?: { numerator: number; denominator: number };
	mediaAssets?: FcpxmlMediaAsset[];
}) {
	const { xml, warnings: exportWarnings } = exportSceneToFcpxml({
		project: project(fps),
		scene: scene({ main, overlay, audio, bookmarks }),
		mediaAssets,
	});
	const imported = importFcpxml({
		text: xml,
		mediaAssets,
		makeId: makeIds(),
	});
	if (!imported.ok) throw new Error(`import failed: ${imported.error}`);
	return { ...imported.result, xml, exportWarnings };
}

const fcpxml = (body: string, version = "1.10"): string =>
	[
		'<?xml version="1.0" encoding="UTF-8"?>',
		"<!DOCTYPE fcpxml>",
		`<fcpxml version="${version}">`,
		body,
		"</fcpxml>",
	].join("\n");

const SEQUENCE = (spine: string): string =>
	fcpxml(
		[
			'<resources><asset id="r2" name="clip.mp4" duration="5s">',
			'<media-rep kind="original-media" src="./Media/clip.mp4"/>',
			"</asset></resources>",
			'<library><event name="Launch"><project name="Launch"><sequence duration="5s">',
			`<spine>${spine}</spine>`,
			"</sequence></project></event></library>",
		].join("\n"),
	);

function importText(text: string, mediaAssets: FcpxmlMediaAsset[] = MEDIA) {
	const result = importFcpxml({ text, mediaAssets, makeId: makeIds() });
	if (!result.ok) throw new Error(`import failed: ${result.error}`);
	return result.result;
}

describe("parseFcpxmlTime", () => {
	test("reads whole and rational seconds as ticks", () => {
		expect(parseFcpxmlTime("0s")).toBe(0);
		expect(parseFcpxmlTime("5s")).toBe(5 * S);
		expect(parseFcpxmlTime("3/2s")).toBe(180_000);
		expect(parseFcpxmlTime("-1/2s")).toBe(-60_000);
	});

	test("29.97 fps frames land on the nearest tick", () => {
		expect(parseFcpxmlTime("1001/30000s")).toBe(4004);
		expect(parseFcpxmlTime("1001/1000s")).toBe(120_120);
		expect(parseFcpxmlTime("3003/30000s")).toBe(12_012);
	});

	test("rejects anything that is not a rational second count", () => {
		expect(parseFcpxmlTime(undefined)).toBeUndefined();
		expect(parseFcpxmlTime("")).toBeUndefined();
		expect(parseFcpxmlTime("5")).toBeUndefined();
		expect(parseFcpxmlTime("5.5s")).toBeUndefined();
		expect(parseFcpxmlTime("1/0s")).toBeUndefined();
		expect(parseFcpxmlTime("abc")).toBeUndefined();
	});
});

describe("importFcpxml round trip", () => {
	test("rebuilds the scene C3 exported", () => {
		const { scene: imported } = roundTrip({
			main: [
				video("A", 0, 2, { trimStart: mt(S), transitionOut: fade(1) }),
				video("B", 2, 3),
			],
			overlay: [
				videoTrack("Top", [video("E", 1, 1)]),
				videoTrack("Middle", [video("F", 2.5, 1, { hidden: true })]),
			],
			audio: [audioTrack("Music", [audioElement("M", 0.5, 3)])],
			bookmarks: [{ time: mt(4 * S), note: "Hook" }],
		});

		expect(imported.name).toBe("Launch");
		expect(imported.isMain).toBe(false);

		const main = imported.tracks.main.elements;
		expect(main.map((element) => element.type)).toEqual(["video", "video"]);
		expect(main.map((element) => element.startTime)).toEqual([
			mt(0),
			mt(2 * S),
		]);
		expect(main.map((element) => element.duration)).toEqual([
			mt(2 * S),
			mt(3 * S),
		]);
		expect(main.map((element) => element.trimStart)).toEqual([mt(S), mt(0)]);
		expect(main.map((element) => element.hidden)).toEqual([false, false]);
		expect(main[0]?.transitionOut).toMatchObject({
			presetId: "fade",
			duration: S,
			isOverlap: false,
		});

		expect(imported.tracks.overlay).toHaveLength(2);
		const top = imported.tracks.overlay[0]?.elements ?? [];
		const middle = imported.tracks.overlay[1]?.elements ?? [];
		expect(top.map((element) => element.name)).toEqual(["E"]);
		expect(top[0]).toMatchObject({ type: "video", startTime: S, duration: S });
		expect(middle.map((element) => element.name)).toEqual(["F"]);
		expect(middle[0]).toMatchObject({ hidden: true, startTime: 2.5 * S });

		expect(imported.tracks.audio).toHaveLength(1);
		const music = imported.tracks.audio[0]?.elements[0];
		expect(music).toMatchObject({
			type: "audio",
			sourceType: "upload",
			mediaId: "audio-1",
			startTime: 0.5 * S,
			duration: 3 * S,
		});

		expect(imported.bookmarks).toEqual([{ time: mt(4 * S), note: "Hook" }]);
	});

	test("keeps the gap between non-adjacent clips and warns about nothing", () => {
		const {
			scene: imported,
			warnings,
			unmatched,
		} = roundTrip({
			main: [video("A", 0, 2), video("B", 3, 2)],
		});

		expect(unmatched).toEqual([]);
		expect(warnings).toEqual([]);
		expect(
			imported.tracks.main.elements.map((element) => element.startTime),
		).toEqual([mt(0), mt(3 * S)]);
		expect(
			imported.tracks.main.elements.map((element) => element.duration),
		).toEqual([mt(2 * S), mt(2 * S)]);
	});

	test("reports the same element order for stacked lanes", () => {
		const { scene: imported } = roundTrip({
			main: [video("A", 0, 3)],
			overlay: [
				videoTrack("Top", [video("E", 0, 1)]),
				videoTrack("Middle", [video("F", 1, 1)]),
			],
			audio: [
				audioTrack("Music", [audioElement("M", 0, 1)]),
				audioTrack("Voice", [audioElement("V", 1, 1)]),
			],
		});

		expect(
			imported.tracks.overlay.map(
				(track) => track.elements.map((element) => element.name)[0],
			),
		).toEqual(["E", "F"]);
		expect(
			imported.tracks.audio.map(
				(track) => track.elements.map((element) => element.name)[0],
			),
		).toEqual(["M", "V"]);
	});
});

describe("importFcpxml document checks", () => {
	test("rejects a version older than 1.8", () => {
		const text = fcpxml("<library/>", "1.6");

		expect(importFcpxml({ text, mediaAssets: [], makeId: makeIds() })).toEqual({
			ok: false,
			error: "Only Final Cut Pro XML 1.8 to 1.11 can be imported.",
		});
	});

	test("rejects a version newer than 1.11", () => {
		const text = fcpxml("<library/>", "1.12");

		expect(importFcpxml({ text, mediaAssets: [], makeId: makeIds() })).toEqual({
			ok: false,
			error: "Only Final Cut Pro XML 1.8 to 1.11 can be imported.",
		});
	});

	test("rejects a file with no project timeline", () => {
		const text = fcpxml(
			'<library><event name="Launch"><project name="Launch"/></event></library>',
		);

		expect(importFcpxml({ text, mediaAssets: [], makeId: makeIds() })).toEqual({
			ok: false,
			error: "This file has no project timeline.",
		});
	});

	test("surfaces an unsafe DTD as an error", () => {
		const text = `<!DOCTYPE fcpxml [<!ENTITY x "y">]><fcpxml version="1.10"/>`;

		expect(importFcpxml({ text, mediaAssets: [], makeId: makeIds() })).toEqual({
			ok: false,
			error: "This file uses XML features we do not accept.",
		});
	});
});

describe("importFcpxml unsupported content", () => {
	test("reports an unknown asset and imports no element for it", () => {
		const text = SEQUENCE(
			'<asset-clip ref="r9" name="Missing" offset="0s" start="0s" duration="2s"/>',
		);
		const { scene: imported, unmatched } = importText(text, []);

		expect(unmatched).toEqual(["r9"]);
		expect(imported.tracks.main.elements).toEqual([]);
	});

	test("reports an unmatched media URL by its source", () => {
		const text = SEQUENCE(
			'<asset-clip ref="r2" name="clip.mp4" offset="0s" start="0s" duration="2s"/>',
		);
		const { scene: imported, unmatched } = importText(text, [
			{ id: "other", name: "other.mp4", type: "video" },
		]);

		expect(unmatched).toEqual(["./Media/clip.mp4"]);
		expect(imported.tracks.main.elements).toEqual([]);
	});

	test("skips a title with the exact warning", () => {
		const text = SEQUENCE(
			['<title name="Lower Third" offset="2s" duration="1s" lane="1"/>'].join(
				"\n",
			),
		);
		const { warnings, scene: imported } = importText(text);

		expect(warnings).toEqual([
			'Skipped title "Lower Third" at 2s: not supported yet.',
		]);
		expect(imported.tracks.overlay).toEqual([]);
	});

	test("skips a compound clip with a warning", () => {
		const text = SEQUENCE(
			'<mc-clip name="Compound" offset="0s" duration="2s"/>',
		);
		const { warnings } = importText(text);

		expect(warnings).toEqual([
			'Skipped mc-clip "Compound" at 0s: not supported yet.',
		]);
	});
});

describe("importFcpxml timing", () => {
	test("converts 29.97 fps rational durations to the nearest tick", () => {
		const text = SEQUENCE(
			'<asset-clip ref="r2" name="A" offset="0s" start="1001/30000s" duration="1001/30000s"/>',
		);
		const { scene: imported } = importText(text);

		expect(imported.tracks.main.elements[0]).toMatchObject({
			duration: 4004,
			trimStart: 4004,
		});
	});

	test("skips an element whose time attribute cannot be read", () => {
		const text = SEQUENCE(
			'<asset-clip ref="r2" name="A" offset="0s" start="0s" duration="soon"/>',
		);
		const { warnings, scene: imported } = importText(text);

		expect(warnings).toEqual(['Skipped "A": unreadable time.']);
		expect(imported.tracks.main.elements).toEqual([]);
	});

	test("anchors a lane element back to its timeline position", () => {
		const text = SEQUENCE(
			[
				'<asset-clip ref="r2" name="A" offset="0s" start="1s" duration="2s">',
				'<asset-clip ref="r2" name="E" offset="5/2s" start="0s" duration="1s" lane="1"/>',
				"</asset-clip>",
			].join("\n"),
		);
		const { scene: imported } = importText(text);

		expect(imported.tracks.overlay[0]?.elements[0]).toMatchObject({
			name: "E",
			startTime: 1.5 * S,
		});
	});

	test("warns when an audio asset sits on a video lane", () => {
		const text = SEQUENCE(
			[
				'<asset-clip ref="r2" name="A" offset="0s" start="0s" duration="2s">',
				'<asset-clip ref="r3" name="Music" offset="0s" start="0s" duration="1s" lane="1"/>',
				"</asset-clip>",
			].join("\n"),
		);
		const { warnings, scene: imported } = importText(
			text.replace(
				"</resources>",
				[
					'<asset id="r3" name="music.mp3" duration="5s">',
					'<media-rep kind="original-media" src="./Media/music.mp3"/>',
					"</asset></resources>",
				].join("\n"),
			),
		);

		expect(warnings).toEqual([
			'Skipped audio clip "Music" on a video track; it needs an audio track.',
		]);
		expect(imported.tracks.overlay).toEqual([]);
	});
});
