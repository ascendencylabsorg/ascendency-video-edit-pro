import { describe, expect, test } from "bun:test";
/* eslint-disable opencut/prefer-object-params -- test fixtures read best with positional shorthand. */
import type { TProject } from "@/project/types";
import type { TScene, VideoElement, VideoTrack } from "@/timeline/types";
import type { MediaTime } from "@/wasm";
import { edlTimecode, exportSceneToEdl } from "../export";

const S = 120_000;
// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- MediaTime is a plain number at runtime.
const mt = (value: number): MediaTime => value as MediaTime;

const project = (
	fps = { numerator: 30, denominator: 1 },
	name = "Launch",
): TProject => ({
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
	trimStartSec = 0,
): VideoElement => ({
	id,
	name: id,
	type: "video",
	mediaId: "media-1",
	startTime: mt(startSec * S),
	duration: mt(durationSec * S),
	trimStart: mt(trimStartSec * S),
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

const scene = ({
	main = [],
	overlay = [],
	audio = [],
}: {
	main?: VideoElement[];
	overlay?: TScene["tracks"]["overlay"];
	audio?: TScene["tracks"]["audio"];
}): TScene => ({
	id: "scene-1",
	name: "Scene 1",
	isMain: true,
	tracks: {
		main: videoTrack("Main", main),
		overlay,
		audio,
	},
	bookmarks: [],
	createdAt: new Date(0),
	updatedAt: new Date(0),
});

const exportScene = ({
	main = [],
	overlay = [],
	audio = [],
	fps,
	name,
}: {
	main?: VideoElement[];
	overlay?: TScene["tracks"]["overlay"];
	audio?: TScene["tracks"]["audio"];
	fps?: { numerator: number; denominator: number };
	name?: string;
}) =>
	exportSceneToEdl({
		project: project(fps, name),
		scene: scene({ main, overlay, audio }),
	});

describe("edlTimecode", () => {
	test("writes zero frames as the start of the hour", () => {
		expect(edlTimecode({ frames: 0, fps: 30 })).toBe("00:00:00:00");
	});

	test("rolls frames into the hour column", () => {
		expect(edlTimecode({ frames: 108_029, fps: 30 })).toBe("01:00:00:29");
	});

	test("rolls a full second of frames", () => {
		expect(edlTimecode({ frames: 25, fps: 25 })).toBe("00:00:01:00");
	});
});

describe("exportSceneToEdl", () => {
	test("writes the header and one event per main clip", () => {
		const { text, warnings } = exportScene({
			main: [video("A", 0, 2, 1), video("B", 3, 1)],
		});

		expect(text).toBe(
			[
				"TITLE: Launch",
				"FCM: NON-DROP FRAME",
				"",
				"001  AX       V     C        00:00:01:00 00:00:03:00 01:00:00:00 01:00:02:00",
				"* FROM CLIP NAME: A",
				"",
				"002  AX       V     C        00:00:00:00 00:00:01:00 01:00:03:00 01:00:04:00",
				"* FROM CLIP NAME: B",
				"",
				"",
			].join("\n"),
		);
		expect(text.startsWith("TITLE: Launch\nFCM: NON-DROP FRAME\n")).toBe(true);
		expect(text.endsWith("\n")).toBe(true);
		expect(warnings).toEqual([]);
	});

	test("numbers events from one in time order", () => {
		const { text } = exportScene({
			main: [video("Late", 4, 1), video("Early", 0, 1)],
		});
		const lines = text.split("\n").filter((line) => line.includes("AX"));

		expect(lines).toHaveLength(2);
		expect(lines[0]?.startsWith("001")).toBe(true);
		expect(text.indexOf("* FROM CLIP NAME: Early")).toBeLessThan(
			text.indexOf("* FROM CLIP NAME: Late"),
		);
	});

	test("warns that a fractional frame rate is written as a whole one", () => {
		const { warnings } = exportScene({
			main: [video("A", 0, 1)],
			fps: { numerator: 30000, denominator: 1001 },
		});

		expect(warnings).toContain(
			"Frame rate 29.970 written as 30 fps non-drop.",
		);
	});

	test("warns once that other tracks are left out", () => {
		const { warnings } = exportScene({
			main: [video("A", 0, 2)],
			overlay: [videoTrack("Top", [video("E", 0, 1)])],
		});

		expect(warnings).toEqual(["Only the main track is in the EDL."]);
	});

	test("keeps a retimed clip and warns about the speed change", () => {
		const { text, warnings } = exportScene({
			main: [video("A", 0, 2)],
		});
		const retimed = exportScene({
			main: [{ ...video("A", 0, 2), retime: { rate: 2 } }],
		});

		expect(warnings).toEqual([]);
		expect(retimed.text).toContain("* FROM CLIP NAME: A");
		expect(retimed.warnings).toEqual(['Speed change on "A" not exported yet.']);
		expect(text).toContain("001  AX");
	});
});
