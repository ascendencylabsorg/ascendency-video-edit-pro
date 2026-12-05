import { describe, expect, test } from "bun:test";
/* eslint-disable opencut/prefer-object-params -- test fixtures read best with positional shorthand. */
import type { TProject } from "@/project/types";
import type {
	AudioTrack,
	TextElement,
	TScene,
	UploadAudioElement,
	VideoElement,
	VideoTrack,
} from "@/timeline/types";
import type { MediaTime } from "@/wasm";
import type { XmlElement } from "../../fcpxml/parse-xml";
import { parseXml } from "../../fcpxml/parse-xml";
import type { XmemlMediaAsset } from "../export";
import { exportSceneToXmeml } from "../export";

const S = 120_000;
// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- MediaTime is a plain number at runtime.
const mt = (value: number): MediaTime => value as MediaTime;

const MEDIA: XmemlMediaAsset[] = [
	{ id: "media-1", name: "clip.mp4", type: "video" },
	{ id: "audio-1", name: "music.mp3", type: "audio" },
];

const project = (
	name = "Launch",
	fps = { numerator: 30, denominator: 1 },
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
	mediaId: "audio-1",
	startTime: mt(startSec * S),
	duration: mt(durationSec * S),
	trimStart: mt(0),
	trimEnd: mt(0),
	params: {},
});

const audioTrack = (
	name: string,
	elements: UploadAudioElement[],
): AudioTrack => ({
	id: `track-${name}`,
	name,
	type: "audio",
	elements,
	muted: false,
});

const textElement = (id: string): TextElement => ({
	id,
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
}: {
	main?: VideoElement[];
	overlay?: TScene["tracks"]["overlay"];
	audio?: AudioTrack[];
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
	mediaAssets = MEDIA,
	fps,
	name,
}: {
	main?: VideoElement[];
	overlay?: TScene["tracks"]["overlay"];
	audio?: AudioTrack[];
	mediaAssets?: XmemlMediaAsset[];
	fps?: { numerator: number; denominator: number };
	name?: string;
}) =>
	exportSceneToXmeml({
		project: project(name, fps),
		scene: scene({ main, overlay, audio }),
		mediaAssets,
	});

function rootOf(xml: string): XmlElement {
	const result = parseXml(xml);
	if (!result.ok) throw new Error(`expected a parse, got: ${result.error}`);
	return result.root;
}

function childOf({
	element,
	name,
}: {
	element: XmlElement;
	name: string;
}): XmlElement {
	const found = element.children.find((item) => item.name === name);
	if (found === undefined) {
		throw new Error(`no <${name}> in <${element.name}>`);
	}
	return found;
}

function childrenNamed({
	element,
	name,
}: {
	element: XmlElement;
	name: string;
}): XmlElement[] {
	return element.children.filter((item) => item.name === name);
}

function nth({
	elements,
	index,
}: {
	elements: XmlElement[];
	index: number;
}): XmlElement {
	const element = elements[index];
	if (element === undefined) throw new Error(`no element at ${index}`);
	return element;
}

/** The XML slice of every clipitem, so text values can be read exactly. */
function clipItems(xml: string): string[] {
	return xml
		.split("<clipitem ")
		.slice(1)
		.map((block) => block.slice(0, block.indexOf("</clipitem>")));
}

describe("exportSceneToXmeml sequence", () => {
	test("writes video and audio tracks with exact frame positions", () => {
		const { xml } = exportScene({
			main: [video("A", 0, 2), video("B", 3, 2, { trimStart: mt(0.5 * S) })],
			audio: [audioTrack("Music", [audioElement("M", 0, 2)])],
		});

		const root = rootOf(xml);
		expect(root.name).toBe("xmeml");
		expect(root.attributes.version).toBe("4");

		const sequence = childOf({ element: root, name: "sequence" });
		expect(sequence.attributes.id).toBe("sequence-1");

		const media = childOf({ element: sequence, name: "media" });
		const videoTracks = childrenNamed({
			element: childOf({ element: media, name: "video" }),
			name: "track",
		});
		expect(videoTracks).toHaveLength(1);
		expect(
			childrenNamed({
				element: nth({ elements: videoTracks, index: 0 }),
				name: "clipitem",
			}),
		).toHaveLength(2);

		const audioTracks = childrenNamed({
			element: childOf({ element: media, name: "audio" }),
			name: "track",
		});
		expect(audioTracks).toHaveLength(1);
		expect(
			childrenNamed({
				element: nth({ elements: audioTracks, index: 0 }),
				name: "clipitem",
			}),
		).toHaveLength(1);

		const clips = clipItems(xml);
		expect(clips).toHaveLength(3);

		expect(clips[0]).toContain("<start>0</start>");
		expect(clips[0]).toContain("<end>60</end>");
		expect(clips[0]).toContain("<in>0</in>");
		expect(clips[0]).toContain("<out>60</out>");
		expect(clips[0]).toContain("<duration>60</duration>");

		expect(clips[1]).toContain("<start>90</start>");
		expect(clips[1]).toContain("<end>150</end>");
		expect(clips[1]).toContain("<in>15</in>");
		expect(clips[1]).toContain("<out>75</out>");

		expect(clips[2]).toContain("<start>0</start>");
		expect(clips[2]).toContain("<end>60</end>");
	});

	test("uses the short file reference the second time a media id appears", () => {
		const { xml } = exportScene({ main: [video("A", 0, 2), video("B", 2, 2)] });
		const clips = clipItems(xml);

		expect(clips[0]).toContain('<file id="file-1">');
		expect(clips[0]).toContain("<pathurl>file://localhost/clip.mp4</pathurl>");
		expect(clips[1]).toContain('<file id="file-1"/>');
		expect(clips[1]).not.toContain("pathurl");
	});

	test("29.97 fps writes timebase 30 and ntsc TRUE", () => {
		const { xml } = exportScene({
			main: [video("A", 0, 1)],
			fps: { numerator: 30000, denominator: 1001 },
		});

		expect(xml).toContain("<timebase>30</timebase>");
		expect(xml).toContain("<ntsc>TRUE</ntsc>");
	});

	test("writes the main track first, then overlays from the bottom up", () => {
		const { xml } = exportScene({
			main: [video("A", 0, 2)],
			overlay: [
				videoTrack("Top", [video("E", 0, 1)]),
				videoTrack("Middle", [video("F", 0, 1)]),
			],
		});
		const clips = clipItems(xml);

		expect(clips[0]).toContain("<name>A</name>");
		expect(clips[1]).toContain("<name>F</name>");
		expect(clips[2]).toContain("<name>E</name>");
	});

	test("escapes an ampersand and angle brackets in the project name", () => {
		const { xml } = exportScene({
			main: [video("A", 0, 2)],
			name: "Cut & Paste <final>",
		});

		expect(xml).toContain("<name>Cut &amp; Paste &lt;final&gt;</name>");
		expect(rootOf(xml).name).toBe("xmeml");
	});
});

describe("exportSceneToXmeml unsupported content", () => {
	test("skips a text clip with one warning", () => {
		const { xml, warnings } = exportScene({
			overlay: [
				{
					id: "track-text",
					name: "Text",
					type: "text",
					elements: [textElement("text-1")],
					hidden: false,
				},
			],
		});

		expect(xml).not.toContain("Title");
		expect(warnings).toContain("1 text clip is not in the XML file.");
	});

	test("counts several skipped clips into one warning per kind", () => {
		const { warnings } = exportScene({
			overlay: [
				{
					id: "track-text",
					name: "Text",
					type: "text",
					elements: [textElement("text-1"), textElement("text-2")],
					hidden: false,
				},
			],
		});

		expect(warnings).toContain("2 text clips are not in the XML file.");
	});

	test("warns once each for speed curves, transitions and effects", () => {
		const { warnings } = exportScene({
			main: [
				video("A", 0, 2, {
					retime: { rate: 2, curve: { points: [1, 2], sourceSpan: 2 * S } },
					effects: [
						{ id: "effect-1", type: "blur", params: {}, enabled: true },
					],
					transitionOut: {
						id: "transition-1",
						presetId: "fade",
						duration: mt(S),
						isOverlap: false,
					},
				}),
			],
		});

		expect(warnings).toContain("Speed curves are not in the XML file.");
		expect(warnings).toContain("Transitions are not in the XML file.");
		expect(warnings).toContain("Effects are not in the XML file.");
	});

	test("warns about a transition on the incoming edge too", () => {
		const incoming = video("A", 0, 2);
		Object.assign(incoming, {
			transitionIn: {
				id: "transition-2",
				presetId: "fade",
				duration: mt(S),
				isOverlap: false,
			},
		});

		const { warnings } = exportScene({ main: [incoming] });

		expect(warnings).toContain("Transitions are not in the XML file.");
	});
});
