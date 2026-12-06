import { describe, expect, test } from "bun:test";
/* eslint-disable opencut/prefer-object-params -- fixtures read best positionally. */
import {
	importTimelineFileText,
	kindFromFile,
} from "@/interchange/import-timeline-file";
import type { ImportMediaAsset } from "@/interchange/otio/import";
import type { TProject } from "@/project/types";
import type { TScene, VideoElement, VideoTrack } from "@/timeline/types";
import type { MediaTime } from "@/wasm";
import type { XmemlMediaAsset } from "../export";
import { exportSceneToXmeml } from "../export";
import { parseXmeml, xmemlToOtio } from "../import";

const S = 120_000;
// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- MediaTime is a plain number at runtime.
const mt = (value: number): MediaTime => value as MediaTime;

function makeIds(): () => string {
	let next = 0;
	return () => `id-${++next}`;
}

interface ClipSpec {
	/** The clipitem's own name; empty means the file name is all it has. */
	name: string;
	file: string;
	start: number;
	end: number;
	in: number;
	out: number;
}

/** The two clipitems Premiere or Resolve would write for a simple cut. */
const TWO_CLIPS: ClipSpec[] = [
	{ name: "A", file: "a.mp4", start: 0, end: 90, in: 30, out: 120 },
	{ name: "B", file: "b.mp4", start: 90, end: 150, in: 0, out: 60 },
];

const MEDIA: ImportMediaAsset[] = [
	{ id: "media-a", name: "a.mp4", type: "video" },
	{ id: "media-b", name: "b.mp4", type: "video" },
];

const AUDIO_MEDIA: ImportMediaAsset = {
	id: "media-music",
	name: "music.mp3",
	type: "audio",
};

const AUDIO_CLIP: ClipSpec = {
	name: "M",
	file: "music.mp3",
	start: 0,
	end: 120,
	in: 0,
	out: 120,
};

function clipItemXml({ clip }: { clip: ClipSpec }): string {
	const named = clip.name.length > 0 ? `<name>${clip.name}</name>` : "";
	return [
		"<clipitem>",
		named,
		`<start>${clip.start}</start>`,
		`<end>${clip.end}</end>`,
		`<in>${clip.in}</in>`,
		`<out>${clip.out}</out>`,
		"<file>",
		`<name>${clip.file}</name>`,
		`<pathurl>file://localhost/${clip.file}</pathurl>`,
		"</file>",
		"</clipitem>",
	].join("");
}

/** A one-video-track xmeml sequence at timebase 30, flagged NTSC on request. */
function xmemlText({
	clips,
	videoTracks,
	audioTracks = [],
	ntsc = false,
}: {
	/** The single video track, when `videoTracks` is not given. */
	clips?: ClipSpec[];
	videoTracks?: ClipSpec[][];
	audioTracks?: ClipSpec[][];
	ntsc?: boolean;
}): string {
	const videos = videoTracks ?? (clips === undefined ? [] : [clips]);
	const section = ({ kind, tracks }: { kind: string; tracks: ClipSpec[][] }) =>
		[
			`<${kind}>`,
			...tracks.map((track) =>
				[
					"<track>",
					...track.map((clip) => clipItemXml({ clip })),
					"</track>",
				].join("\n"),
			),
			`</${kind}>`,
		].join("\n");

	return [
		'<?xml version="1.0" encoding="UTF-8"?>',
		"<!DOCTYPE xmeml>",
		'<xmeml version="4">',
		'<sequence id="sequence-1">',
		"<name>Cut 1</name>",
		`<rate><timebase>30</timebase><ntsc>${ntsc ? "TRUE" : "FALSE"}</ntsc></rate>`,
		"<media>",
		section({ kind: "video", tracks: videos }),
		section({ kind: "audio", tracks: audioTracks }),
		"</media>",
		"</sequence>",
		"</xmeml>",
	].join("\n");
}

describe("parseXmeml", () => {
	test("reads the sequence name, rate and both clipitems", () => {
		const parsed = parseXmeml({ text: xmemlText({ clips: TWO_CLIPS }) });
		if (!parsed.ok) throw new Error(parsed.error);

		expect(parsed.title).toBe("Cut 1");
		expect(parsed.fps).toBe(30);
		expect(parsed.events).toHaveLength(2);
		expect(parsed.events[0]).toEqual({
			number: 1,
			reel: "a.mp4",
			track: "V",
			trackKind: "video",
			trackIndex: 1,
			sourceIn: 30,
			sourceOut: 120,
			recordIn: 0,
			recordOut: 90,
			clipName: "A",
		});
		expect(parsed.events[1]?.recordIn).toBe(90);
		expect(parsed.warnings).toEqual([]);
	});

	test("reads an NTSC sequence rate as timebase * 1000 / 1001", () => {
		const parsed = parseXmeml({
			text: xmemlText({ clips: TWO_CLIPS, ntsc: true }),
		});
		if (!parsed.ok) throw new Error(parsed.error);

		expect(parsed.fps).toBeCloseTo(29.97, 2);
	});

	test("leaves out a clip that touches a transition, and names it", () => {
		const parsed = parseXmeml({
			text: xmemlText({
				clips: [
					TWO_CLIPS[0],
					{ name: "C", file: "c.mp4", start: -1, end: -1, in: 0, out: 60 },
				],
			}),
		});
		if (!parsed.ok) throw new Error(parsed.error);

		expect(parsed.events).toHaveLength(1);
		expect(parsed.warnings).toEqual(["Skipped a clip next to a transition: C"]);
	});

	test("rejects an xmeml document with no sequence", () => {
		expect(parseXmeml({ text: '<xmeml version="4"></xmeml>' })).toEqual({
			ok: false,
			error: "This XML file has no sequence.",
		});
	});
});

describe("kindFromFile", () => {
	test("tells Final Cut Pro 7 XML from FCPXML by its root element", () => {
		expect(
			kindFromFile({
				name: "cut.xml",
				text: '<?xml version="1.0"?><xmeml version="4">',
			}),
		).toBe("xmeml");
		expect(kindFromFile({ name: "cut.xml", text: "<fcpxml>" })).toBe("fcpxml");
	});

	test("keeps the extension's answer for everything else", () => {
		expect(kindFromFile({ name: "cut.edl", text: "" })).toBe("edl");
	});
});

describe("xmemlToOtio", () => {
	test("keeps video and audio clips on tracks of their own kind", () => {
		const parsed = parseXmeml({
			text: xmemlText({
				clips: [TWO_CLIPS[0]],
				audioTracks: [[AUDIO_CLIP]],
			}),
		});
		if (!parsed.ok) throw new Error(parsed.error);

		const tracks = xmemlToOtio({
			title: parsed.title,
			events: parsed.events,
			fps: parsed.fps,
		}).tracks.children;

		expect(tracks.map((track) => track.kind)).toEqual(["Video", "Audio"]);
		expect(tracks[0]?.children).toHaveLength(1);
		expect(tracks[0]?.children[0]?.OTIO_SCHEMA).toBe("Clip.2");
		expect(tracks[1]?.children).toHaveLength(1);
		expect(tracks[1]?.children[0]?.OTIO_SCHEMA).toBe("Clip.2");
	});

	test("gives each video track its own track, in file order", () => {
		const parsed = parseXmeml({
			text: xmemlText({
				videoTracks: [
					[TWO_CLIPS[0]],
					[{ name: "B", file: "b.mp4", start: 0, end: 60, in: 0, out: 60 }],
				],
			}),
		});
		if (!parsed.ok) throw new Error(parsed.error);

		const tracks = xmemlToOtio({
			title: parsed.title,
			events: parsed.events,
			fps: parsed.fps,
		}).tracks.children;

		expect(tracks).toHaveLength(2);
		expect(tracks.map((track) => track.kind)).toEqual(["Video", "Video"]);
		expect(tracks[0]?.name).toBe("Main");
		expect(tracks[1]?.name).toBe("Video 2");
		expect(tracks[1]?.children).toHaveLength(1);
	});

	test("starts a later track a gap in, so tracks stay aligned", () => {
		const parsed = parseXmeml({
			text: xmemlText({
				clips: [TWO_CLIPS[0]],
				audioTracks: [
					[
						{
							name: "M",
							file: "music.mp3",
							start: 30,
							end: 150,
							in: 0,
							out: 120,
						},
					],
				],
			}),
		});
		if (!parsed.ok) throw new Error(parsed.error);

		const tracks = xmemlToOtio({
			title: parsed.title,
			events: parsed.events,
			fps: parsed.fps,
		}).tracks.children;

		const audioChildren = tracks[1]?.children ?? [];
		expect(audioChildren[0]?.OTIO_SCHEMA).toBe("Gap.1");
		const audioClip = audioChildren[1];
		if (audioClip?.OTIO_SCHEMA !== "Clip.2") throw new Error("No audio clip.");
		expect(audioClip.name).toBe("M");
	});
});

describe("importTimelineFileText xmeml", () => {
	test("places the clips at the frames the sequence records", () => {
		const result = importTimelineFileText({
			text: xmemlText({ clips: TWO_CLIPS }),
			kind: "xmeml",
			fileName: "cut.xml",
			mediaAssets: MEDIA,
			makeId: makeIds(),
		});
		if (!result.ok) throw new Error(result.error);

		expect(result.unmatched).toEqual([]);
		expect(result.scene.name).toBe("Cut 1");

		const elements = result.scene.tracks.main.elements;
		expect(elements).toHaveLength(2);

		const [first, second] = elements;
		// A: three seconds at 30 fps, from one second into a.mp4.
		expect(first?.startTime).toBe(mt(0));
		expect(first?.duration).toBe(mt(360_000));
		expect(first?.trimStart).toBe(mt(120_000));
		// B: two seconds from the top of b.mp4, right after A.
		expect(second?.startTime).toBe(mt(360_000));
		expect(second?.duration).toBe(mt(240_000));
		expect(second?.trimStart).toBe(mt(0));
	});

	test("puts an audio clipitem on an audio track, never the main one", () => {
		const result = importTimelineFileText({
			text: xmemlText({
				clips: [TWO_CLIPS[0]],
				audioTracks: [[AUDIO_CLIP]],
			}),
			kind: "xmeml",
			fileName: "cut.xml",
			mediaAssets: [...MEDIA, AUDIO_MEDIA],
			makeId: makeIds(),
		});
		if (!result.ok) throw new Error(result.error);

		expect(result.unmatched).toEqual([]);
		const main = result.scene.tracks.main.elements;
		expect(main).toHaveLength(1);
		expect(main.map((element) => element.name)).not.toContain("M");

		const audio = result.scene.tracks.audio.flatMap((track) => track.elements);
		expect(audio.map((element) => element.name)).toEqual(["M"]);
	});

	test("puts a second video track in an overlay, not the main track", () => {
		const result = importTimelineFileText({
			text: xmemlText({
				videoTracks: [
					[TWO_CLIPS[0]],
					[{ name: "B", file: "b.mp4", start: 0, end: 60, in: 0, out: 60 }],
				],
			}),
			kind: "xmeml",
			fileName: "cut.xml",
			mediaAssets: MEDIA,
			makeId: makeIds(),
		});
		if (!result.ok) throw new Error(result.error);

		expect(result.unmatched).toEqual([]);
		const main = result.scene.tracks.main.elements;
		expect(main.map((element) => element.name)).toEqual(["A"]);

		const overlayNames: string[] = [];
		for (const track of result.scene.tracks.overlay) {
			expect(track.type).toBe("video");
			if (track.type !== "video") continue;
			for (const element of track.elements) overlayNames.push(element.name);
		}
		expect(overlayNames).toEqual(["B"]);
	});
});

const EXPORT_MEDIA: XmemlMediaAsset[] = [
	{ id: "media-1", name: "clip.mp4", type: "video" },
];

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

const videoTrack = (elements: VideoElement[]): VideoTrack => ({
	id: "track-main",
	name: "Main",
	type: "video",
	elements,
	muted: false,
	hidden: false,
});

const scene = (): TScene => ({
	id: "scene-1",
	name: "Scene 1",
	isMain: true,
	tracks: {
		main: videoTrack([
			video("A", 0, 2),
			video("B", 3, 2, { trimStart: mt(0.5 * S) }),
		]),
		overlay: [],
		audio: [],
	},
	bookmarks: [],
	createdAt: new Date(0),
	updatedAt: new Date(0),
});

describe("xmeml round trip", () => {
	test("opens the file the exporter writes with the same clips", () => {
		const { xml } = exportSceneToXmeml({
			project: project(),
			scene: scene(),
			mediaAssets: EXPORT_MEDIA,
		});

		const result = importTimelineFileText({
			text: xml,
			kind: "xmeml",
			fileName: "round-trip.xml",
			mediaAssets: EXPORT_MEDIA,
			makeId: makeIds(),
		});
		if (!result.ok) throw new Error(result.error);

		expect(result.unmatched).toEqual([]);

		const elements = result.scene.tracks.main.elements;
		expect(elements).toHaveLength(2);
		expect(elements[0]?.startTime).toBe(mt(0));
		expect(elements[0]?.duration).toBe(mt(240_000));
		expect(elements[1]?.startTime).toBe(mt(360_000));
		expect(elements[1]?.duration).toBe(mt(240_000));
	});
});
