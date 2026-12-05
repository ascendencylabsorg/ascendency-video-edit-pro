import { describe, expect, test } from "bun:test";
/* eslint-disable opencut/prefer-object-params -- test fixtures read best with positional shorthand. */
import type { TProject } from "@/project/types";
import type {
	AudioElement,
	AudioTrack,
	Bookmark,
	TextElement,
	TScene,
	UploadAudioElement,
	VideoElement,
	VideoTrack,
} from "@/timeline/types";
import type { Transition } from "@/transitions/types";
import type { MediaTime } from "@/wasm";
import { exportSceneToOtio } from "../export";
import type {
	OtioClip,
	OtioGap,
	OtioTimeline,
	OtioTrack,
	OtioTrackItem,
	OtioTransition,
} from "../types";

const S = 120_000;
// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- MediaTime is a plain number at runtime.
const mt = (value: number): MediaTime => value as MediaTime;

const MEDIA = [{ id: "media-1", name: "clip.mp4" }];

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
	mediaId: "media-1",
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

const textElement = (content: string): TextElement => ({
	id: "text-1",
	name: "Title",
	type: "text",
	startTime: mt(0),
	duration: mt(2 * S),
	trimStart: mt(0),
	trimEnd: mt(0),
	params: { content },
});

const scene = ({
	main = [],
	overlay = [],
	audio = [],
	bookmarks = [],
}: {
	main?: VideoElement[];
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

const exportScene = (input: {
	main?: VideoElement[];
	overlay?: TScene["tracks"]["overlay"];
	audio?: AudioTrack[];
	bookmarks?: Bookmark[];
}) =>
	exportSceneToOtio({
		project: project(),
		scene: scene(input),
		mediaAssets: MEDIA,
	});

const trackAt = (timeline: OtioTimeline, index: number): OtioTrack => {
	const track = timeline.tracks.children[index];
	if (!track) throw new Error(`no track at index ${index}`);
	return track;
};

const itemAt = (
	timeline: OtioTimeline,
	trackIndex: number,
	itemIndex: number,
): OtioTrackItem => {
	const item = trackAt(timeline, trackIndex).children[itemIndex];
	if (!item) throw new Error(`no item at ${trackIndex}:${itemIndex}`);
	return item;
};

const asClip = (item: OtioTrackItem): OtioClip => {
	if (item.OTIO_SCHEMA !== "Clip.2") {
		throw new Error(`expected a clip, got ${item.OTIO_SCHEMA}`);
	}
	return item;
};

const asGap = (item: OtioTrackItem): OtioGap => {
	if (item.OTIO_SCHEMA !== "Gap.1") {
		throw new Error(`expected a gap, got ${item.OTIO_SCHEMA}`);
	}
	return item;
};

const asTransition = (item: OtioTrackItem): OtioTransition => {
	if (item.OTIO_SCHEMA !== "Transition.1") {
		throw new Error(`expected a transition, got ${item.OTIO_SCHEMA}`);
	}
	return item;
};

const fade = (durationSec: number, isOverlap = false): Transition => ({
	id: "transition-1",
	presetId: "fade",
	duration: mt(durationSec * S),
	isOverlap,
});

/** Every path holding `undefined`; JSON would silently drop these keys. */
function undefinedPaths(value: unknown, path = "$"): string[] {
	if (value === undefined) return [path];
	if (Array.isArray(value)) {
		return value.flatMap((item, index) =>
			undefinedPaths(item, `${path}[${index}]`),
		);
	}
	if (value !== null && typeof value === "object") {
		return Object.entries(value).flatMap(([key, child]) =>
			undefinedPaths(child, `${path}.${key}`),
		);
	}
	return [];
}

describe("exportSceneToOtio", () => {
	test("fills the hole between clips with a gap", () => {
		const timeline = exportScene({
			main: [video("A", 0, 2), video("B", 3, 2)],
		});

		const track = trackAt(timeline, 0);
		expect(track.children.map((item) => item.OTIO_SCHEMA)).toEqual([
			"Clip.2",
			"Gap.1",
			"Clip.2",
		]);

		const gap = asGap(track.children[1]!);
		expect(gap.source_range.start_time.value).toBe(0);
		expect(gap.source_range.duration.value).toBe(30);
		expect(gap.name).toBe("");
	});

	test("writes the trim in point as the source range start", () => {
		const timeline = exportScene({
			main: [video("A", 0, 2, { trimStart: mt(S) })],
		});

		const clip = asClip(itemAt(timeline, 0, 0));
		expect(clip.source_range.start_time.value).toBe(30);
		expect(clip.source_range.duration.value).toBe(60);
	});

	test("retime stretches the source range and adds a LinearTimeWarp", () => {
		const timeline = exportScene({
			main: [video("A", 0, 2, { retime: { rate: 2 } })],
		});

		const clip = asClip(itemAt(timeline, 0, 0));
		expect(clip.source_range.duration.value).toBe(120);
		expect(clip.effects).toHaveLength(1);
		expect(clip.effects[0]).toMatchObject({
			OTIO_SCHEMA: "LinearTimeWarp.1",
			effect_name: "LinearTimeWarp",
			time_scalar: 2,
			enabled: true,
		});
	});

	test("a fade between adjacent clips becomes a SMPTE_Dissolve transition", () => {
		const timeline = exportScene({
			main: [
				video("A", 0, 2, { transitionOut: fade(1) }),
				video("B", 2, 2),
			],
		});

		const track = trackAt(timeline, 0);
		expect(track.children.map((item) => item.OTIO_SCHEMA)).toEqual([
			"Clip.2",
			"Transition.1",
			"Clip.2",
		]);

		const transition = asTransition(track.children[1]!);
		expect(transition.transition_type).toBe("SMPTE_Dissolve");
		expect(transition.in_offset.value).toBe(15);
		expect(transition.out_offset.value).toBe(15);
		expect(transition.metadata.ascendency).toMatchObject({
			presetId: "fade",
			isOverlap: false,
			transitionId: "transition-1",
		});
	});

	test("stacks main, overlays reversed, then audio", () => {
		const timeline = exportScene({
			main: [video("A", 0, 2)],
			overlay: [
				videoTrack("Top", []),
				videoTrack("Lower", []),
			],
			audio: [audioTrack("Music", [audioElement("M", 0, 2)])],
		});

		expect(timeline.tracks.children.map((track) => track.name)).toEqual([
			"Main",
			"Lower",
			"Top",
			"Music",
		]);
		expect(timeline.tracks.children.map((track) => track.kind)).toEqual([
			"Video",
			"Video",
			"Video",
			"Audio",
		]);
	});

	test("text becomes a Text generator reference", () => {
		const timeline = exportScene({
			overlay: [
				{
					id: "track-text",
					name: "Text",
					type: "text",
					elements: [textElement("Hello")],
					hidden: false,
				},
			],
		});

		const clip = asClip(itemAt(timeline, 1, 0));
		const reference = clip.media_references.DEFAULT_MEDIA;
		expect(reference.OTIO_SCHEMA).toBe("GeneratorReference.1");
		expect(reference).toMatchObject({
			generator_kind: "Text",
			parameters: { content: "Hello" },
			available_range: null,
		});
	});

	test("an unknown media id falls back to a MissingReference", () => {
		const timeline = exportScene({
			main: [video("A", 0, 2, { mediaId: "media-unknown" })],
		});

		const clip = asClip(itemAt(timeline, 0, 0));
		expect(clip.media_references.DEFAULT_MEDIA).toMatchObject({
			OTIO_SCHEMA: "MissingReference.1",
			available_range: null,
			available_image_bounds: null,
		});
	});

	test("bookmarks land on the stack as markers", () => {
		const timeline = exportScene({
			bookmarks: [{ time: mt(4 * S), note: "Hook" }],
		});

		const marker = timeline.tracks.markers[0];
		expect(marker).toBeDefined();
		expect(marker).toMatchObject({
			OTIO_SCHEMA: "Marker.2",
			name: "Hook",
			color: "RED",
			metadata: { ascendency: { color: null } },
		});
		expect(marker?.marked_range.start_time.value).toBe(120);
	});
});

describe("exportSceneToOtio output", () => {
	const richTimeline = () =>
		exportScene({
			main: [
				video("A", 0, 2, { transitionOut: fade(1), retime: { rate: 2 } }),
				video("B", 2, 2, { trimStart: mt(S) }),
				video("C", 5, 1, { mediaId: "media-unknown" }),
				video("D", 3, 1),
			],
			overlay: [
				videoTrack("Top", [video("E", 1, 1)]),
				{
					id: "track-text",
					name: "Text",
					type: "text",
					elements: [textElement("Hello")],
					hidden: false,
				},
			],
			audio: [audioTrack("Music", [audioElement("M", 0, 2)])],
			bookmarks: [{ time: mt(4 * S), note: "Hook", color: "BLUE" }],
		});

	test("is plain JSON that round-trips", () => {
		const timeline = richTimeline();
		expect(JSON.parse(JSON.stringify(timeline))).toEqual(timeline);
	});

	test("never holds an undefined value", () => {
		expect(undefinedPaths(richTimeline())).toEqual([]);
	});

	test("records the timeline identity", () => {
		const timeline = richTimeline();
		expect(timeline.OTIO_SCHEMA).toBe("Timeline.1");
		expect(timeline.name).toBe("Launch \u2013 Scene 1");
		expect(timeline.global_start_time?.value).toBe(0);
		expect(timeline.tracks.OTIO_SCHEMA).toBe("Stack.1");
		expect(timeline.metadata.ascendency).toEqual({
			projectId: "project-1",
			sceneId: "scene-1",
			canvas: { width: 1920, height: 1080 },
			fps: { numerator: 30, denominator: 1 },
			exportedBy: "Ascendency Video Edit Pro",
		});
	});

	test("keeps a non-transition overlap and annotates it", () => {
		const timeline = exportScene({
			main: [video("A", 0, 2), video("B", 1, 2)],
		});

		const track = trackAt(timeline, 0);
		expect(track.children.map((item) => item.OTIO_SCHEMA)).toEqual([
			"Clip.2",
			"Clip.2",
		]);
		expect(asClip(track.children[1]!).metadata.ascendency).toMatchObject({
			elementId: "B",
			overlapTicks: 120_000,
		});
	});
});
