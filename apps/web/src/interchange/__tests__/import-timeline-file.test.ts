import { describe, expect, test } from "bun:test";
/* eslint-disable opencut/prefer-object-params -- fixtures read best positionally. */
import { exportSceneToFcpxml } from "@/interchange/fcpxml/export";
import { exportSceneToOtio } from "@/interchange/otio/export";
import type { ImportMediaAsset } from "@/interchange/otio/import";
import type { TProject } from "@/project/types";
import type {
	AudioTrack,
	TScene,
	UploadAudioElement,
	VideoElement,
	VideoTrack,
} from "@/timeline/types";
import type { MediaTime } from "@/wasm";
import {
	importTimelineFileText,
	kindFromFileName,
	MAX_TIMELINE_FILE_BYTES,
} from "../import-timeline-file";

const S = 120_000;
// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- MediaTime is a plain number at runtime.
const mt = (value: number): MediaTime => value as MediaTime;

const MEDIA: ImportMediaAsset[] = [
	{ id: "media-1", name: "clip.mp4", type: "video" },
	{ id: "audio-1", name: "music.mp3", type: "audio" },
];

function makeIds(): () => string {
	let next = 0;
	return () => `id-${++next}`;
}

const project = ({ name = "Launch" }: { name?: string } = {}): TProject => ({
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

const videoTrack = (elements: VideoElement[]): VideoTrack => ({
	id: "track-main",
	name: "Main",
	type: "video",
	elements,
	muted: false,
	hidden: false,
});

const audioTrack = (elements: UploadAudioElement[]): AudioTrack => ({
	id: "track-audio",
	name: "Audio 1",
	type: "audio",
	elements,
	muted: false,
});

const scene = ({ name = "Scene 1" }: { name?: string } = {}): TScene => ({
	id: "scene-1",
	name,
	isMain: true,
	tracks: {
		main: videoTrack([video("A", 0, 2), video("B", 2, 2)]),
		overlay: [],
		audio: [audioTrack([audioElement("M", 0, 4)])],
	},
	bookmarks: [],
	createdAt: new Date(0),
	updatedAt: new Date(0),
});

const importText = ({
	text,
	kind,
	fileName,
}: {
	text: string;
	kind: "otio" | "fcpxml" | "edl";
	fileName: string;
}) =>
	importTimelineFileText({
		text,
		kind,
		fileName,
		mediaAssets: MEDIA,
		makeId: makeIds(),
	});

const fcpxmlText = ({
	projectName,
	sceneName,
}: {
	projectName?: string;
	sceneName?: string;
} = {}): string =>
	exportSceneToFcpxml({
		project: project({ name: projectName }),
		scene: scene({ name: sceneName }),
		mediaAssets: MEDIA,
	}).xml;

const otioText = ({
	projectName,
	sceneName,
}: {
	projectName?: string;
	sceneName?: string;
} = {}): string =>
	JSON.stringify(
		exportSceneToOtio({
			project: project({ name: projectName }),
			scene: scene({ name: sceneName }),
			mediaAssets: MEDIA.map(({ id, name }) => ({ id, name })),
		}),
	);

/** Two clips with a hole between them, named after the media we can match. */
const edlText = (): string =>
	[
		"TITLE: Launch",
		"FCM: NON-DROP FRAME",
		"",
		"001  AX       V     C        00:00:00:00 00:00:02:00 01:00:00:00 01:00:02:00",
		"* FROM CLIP NAME: clip.mp4",
		"",
		"002  AX       V     C        00:00:00:00 00:00:01:00 01:00:03:00 01:00:04:00",
		"* FROM CLIP NAME: clip.mp4",
		"",
		"",
	].join("\n");

describe("kindFromFileName", () => {
	test("reads the extension in any case", () => {
		expect(kindFromFileName({ name: ".OTIO" })).toBe("otio");
		expect(kindFromFileName({ name: "a.fcpxml" })).toBe("fcpxml");
		expect(kindFromFileName({ name: "b.xml" })).toBe("fcpxml");
		expect(kindFromFileName({ name: "d.EDL" })).toBe("edl");
	});

	test("is undefined for anything else", () => {
		expect(kindFromFileName({ name: "c.mp4" })).toBeUndefined();
		expect(kindFromFileName({ name: "noext" })).toBeUndefined();
	});
});

describe("MAX_TIMELINE_FILE_BYTES", () => {
	test("caps a timeline at fifty megabytes", () => {
		expect(MAX_TIMELINE_FILE_BYTES).toBe(50_000_000);
	});
});

describe("importTimelineFileText round trip", () => {
	test("imports an exported FCPXML timeline back to the same edit", () => {
		const result = importText({
			text: fcpxmlText(),
			kind: "fcpxml",
			fileName: "my-edit.fcpxml",
		});
		if (!result.ok) throw new Error(result.error);

		expect(result.unmatched).toEqual([]);
		expect(result.scene.tracks.main.elements).toHaveLength(
			scene().tracks.main.elements.length,
		);
		expect(result.scene.isMain).toBe(false);
	});

	test("imports an exported OpenTimelineIO timeline back to the same edit", () => {
		const result = importText({
			text: otioText(),
			kind: "otio",
			fileName: "my-edit.otio",
		});
		if (!result.ok) throw new Error(result.error);

		expect(result.unmatched).toEqual([]);
		expect(result.scene.tracks.main.elements).toHaveLength(
			scene().tracks.main.elements.length,
		);
		expect(result.scene.isMain).toBe(false);
	});

	test("imports an exported EDL back to the same edit", () => {
		const result = importText({
			text: edlText(),
			kind: "edl",
			fileName: "my-edit.edl",
		});
		if (!result.ok) throw new Error(result.error);

		expect(result.unmatched).toEqual([]);
		expect(result.scene.tracks.main.elements).toHaveLength(2);
		expect(result.warnings).toContain("EDL read at 30 fps.");
		expect(result.scene.name).toBe("Launch");
		expect(result.scene.isMain).toBe(false);
	});

	test("keeps a name the timeline carries", () => {
		const result = importText({
			text: otioText({ projectName: "Launch", sceneName: "Cut 1" }),
			kind: "otio",
			fileName: "ignored.otio",
		});
		if (!result.ok) throw new Error(result.error);

		expect(result.scene.name).toBe("Launch \u2013 Cut 1");
	});

	test("names a nameless timeline after the file", () => {
		const result = importText({
			text: fcpxmlText({ projectName: "", sceneName: "" }),
			kind: "fcpxml",
			fileName: "my-edit.fcpxml",
		});
		if (!result.ok) throw new Error(result.error);

		expect(result.scene.name).toBe("my-edit");
	});

	test("falls back to a plain name when the file has none either", () => {
		const result = importText({
			text: fcpxmlText({ projectName: "", sceneName: "" }),
			kind: "fcpxml",
			fileName: ".xml",
		});
		if (!result.ok) throw new Error(result.error);

		expect(result.scene.name).toBe("Imported timeline");
	});

	test("never makes the imported scene main", () => {
		const result = importText({
			text: fcpxmlText(),
			kind: "fcpxml",
			fileName: "my-edit.fcpxml",
		});
		if (!result.ok) throw new Error(result.error);

		expect(result.scene.isMain).toBe(false);
	});
});

describe("importTimelineFileText rejects bad text", () => {
	test("a file that is not XML", () => {
		const result = importText({
			text: "not xml",
			kind: "fcpxml",
			fileName: "bad.fcpxml",
		});

		expect(result.ok).toBe(false);
	});

	test("a file that is not OpenTimelineIO", () => {
		const result = importText({
			text: "{}",
			kind: "otio",
			fileName: "bad.otio",
		});

		expect(result.ok).toBe(false);
	});

	test("an EDL with no events in it", () => {
		const result = importText({
			text: "TITLE: Nothing\nFCM: NON-DROP FRAME\n",
			kind: "edl",
			fileName: "bad.edl",
		});

		expect(result).toEqual({
			ok: false,
			error: "No edit events found in this EDL.",
		});
	});
});
