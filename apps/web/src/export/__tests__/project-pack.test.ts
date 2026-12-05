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
import { buildProjectPack } from "../project-pack";

const S = 120_000;
// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- MediaTime is a plain number at runtime.
const mt = (value: number): MediaTime => value as MediaTime;

const MEDIA = [{ id: "media-1", name: "clip.mp4", type: "video" }];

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

const captionElement = (): TextElement => ({
	id: "text-1",
	name: "Caption 1",
	type: "text",
	startTime: mt(0),
	duration: mt(2 * S),
	trimStart: mt(0),
	trimEnd: mt(0),
	params: { content: "Hello" },
});

const scene = ({ captions = false }: { captions?: boolean }): TScene => ({
	id: "scene-1",
	name: "Scene 1",
	isMain: true,
	tracks: {
		main: videoTrack("Main", [video("A", 0, 2)]),
		overlay: captions
			? [
					{
						id: "track-captions",
						name: "Captions",
						type: "text",
						elements: [captionElement()],
						hidden: false,
					},
				]
			: [],
		audio: [],
	},
	bookmarks: [],
	createdAt: new Date(0),
	updatedAt: new Date(0),
});

const decode = ({ bytes }: { bytes: Uint8Array }) =>
	new TextDecoder().decode(bytes);

/** The stored entries of the pack, read back through its central directory. */
function zipEntries({
	bytes,
}: {
	bytes: Uint8Array;
}): { name: string; text: string }[] {
	const view = new DataView(bytes.buffer, bytes.byteOffset);
	const eocd = bytes.length - 22;
	const count = view.getUint16(eocd + 10, true);
	let cursor = view.getUint32(eocd + 16, true);

	const entries: { name: string; text: string }[] = [];
	for (let index = 0; index < count; index += 1) {
		const nameLength = view.getUint16(cursor + 28, true);
		const size = view.getUint32(cursor + 24, true);
		const localOffset = view.getUint32(cursor + 42, true);
		const localNameLength = view.getUint16(localOffset + 26, true);
		const dataOffset = localOffset + 30 + localNameLength;
		entries.push({
			name: decode({
				bytes: bytes.subarray(cursor + 46, cursor + 46 + nameLength),
			}),
			text: decode({ bytes: bytes.subarray(dataOffset, dataOffset + size) }),
		});
		cursor += 46 + nameLength;
	}
	return entries;
}

const names = ({ pack }: { pack: ReturnType<typeof buildProjectPack> }) =>
	zipEntries({ bytes: pack.bytes }).map((entry) => entry.name);

describe("buildProjectPack", () => {
	test("zips every interchange file with a README", () => {
		const pack = buildProjectPack({
			project: project(),
			scene: scene({}),
			mediaAssets: MEDIA,
		});

		expect(pack.filename).toBe("Launch pack.zip");
		const packed = names({ pack });
		expect(packed).toContain("Launch.otio");
		expect(packed).toContain("Launch.fcpxml");
		expect(packed).toContain("Launch.xml");
		expect(packed).toContain("Launch.edl");
		expect(packed).toContain("README.txt");
	});

	test("describes what each file opens in", () => {
		const pack = buildProjectPack({
			project: project(),
			scene: scene({}),
			mediaAssets: MEDIA,
		});

		const readme = zipEntries({ bytes: pack.bytes }).find(
			(entry) => entry.name === "README.txt",
		);
		const text = readme?.text ?? "";
		expect(text).toContain("Launch.otio");
		expect(text).toContain("Launch.fcpxml");
		expect(text).toContain("Launch.xml");
		expect(text).toContain("Launch.edl");
		expect(text).toContain("Premiere Pro");
		expect(text).toContain("DaVinci Resolve");
	});

	test("adds the srt and vtt captions when the scene has caption text", () => {
		const pack = buildProjectPack({
			project: project(),
			scene: scene({ captions: true }),
			mediaAssets: MEDIA,
		});

		const entries = zipEntries({ bytes: pack.bytes });
		expect(entries.map((entry) => entry.name)).toContain("captions.srt");
		expect(entries.map((entry) => entry.name)).toContain("captions.vtt");
		expect(entries.find((entry) => entry.name === "captions.srt")?.text).toBe(
			"1\n00:00:00,000 --> 00:00:02,000\nHello\n",
		);
		expect(entries.find((entry) => entry.name === "captions.vtt")?.text).toBe(
			"WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nHello\n",
		);
	});

	test("leaves the captions out when the scene has none", () => {
		const pack = buildProjectPack({
			project: project(),
			scene: scene({}),
			mediaAssets: MEDIA,
		});

		const packed = names({ pack });
		expect(packed).not.toContain("captions.srt");
		expect(packed).not.toContain("captions.vtt");
	});

	test("prefixes exporter warnings with the kind", () => {
		const pack = buildProjectPack({
			project: project(),
			scene: scene({}),
			mediaAssets: [],
		});

		for (const warning of pack.warnings) {
			expect(warning).toMatch(/^(otio|fcpxml|xmeml|edl): /);
		}
	});
});
