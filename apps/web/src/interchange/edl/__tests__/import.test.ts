import { describe, expect, test } from "bun:test";
import { edlToOtio, parseEdl } from "@/interchange/edl/import";
import {
	importOtioTimeline,
	type ImportMediaAsset,
} from "@/interchange/otio/import";

/** One frame at 30 fps, in MediaTime ticks. */
const FRAME = 4_000;

function makeIds(): () => string {
	let next = 0;
	return () => `id-${++next}`;
}

/** The two-event EDL C9's exporter writes, at 30 fps. */
const TWO_EVENT_EDL = [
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
].join("\n");

/** Two clips with a one-second hole between them, named after the media. */
const TWO_CLIP_EDL = [
	"TITLE: Launch",
	"FCM: NON-DROP FRAME",
	"",
	"001  AX       V     C        00:00:01:00 00:00:03:00 01:00:00:00 01:00:02:00",
	"* FROM CLIP NAME: A.mp4",
	"",
	"002  AX       V     C        00:00:00:00 00:00:01:00 01:00:03:00 01:00:04:00",
	"* FROM CLIP NAME: B.mp4",
	"",
	"",
].join("\n");

describe("parseEdl", () => {
	test("reads the events, their timecodes and their clip names", () => {
		const parsed = parseEdl({ text: TWO_EVENT_EDL, fps: 30 });
		if (!parsed.ok) throw new Error(parsed.error);

		expect(parsed.title).toBe("Launch");
		expect(parsed.events).toHaveLength(2);
		expect(parsed.events[0]).toEqual({
			number: 1,
			reel: "AX",
			track: "V",
			sourceIn: 30,
			sourceOut: 90,
			recordIn: 108_000,
			recordOut: 108_060,
			clipName: "A",
		});
		expect(parsed.events[1]?.clipName).toBe("B");
		expect(parsed.events[1]?.recordIn).toBe(108_090);
		expect(parsed.warnings).toEqual([]);
	});

	test("keeps a dissolve event and warns that it is read as a cut", () => {
		const parsed = parseEdl({
			text: [
				"TITLE: Dissolve",
				"FCM: NON-DROP FRAME",
				"",
				"001  AX       V     C        00:00:00:00 00:00:01:00 01:00:00:00 01:00:01:00",
				"002  AX       V     D    030 00:00:01:00 00:00:02:00 01:00:01:00 01:00:02:00",
			].join("\n"),
			fps: 30,
		});
		if (!parsed.ok) throw new Error(parsed.error);

		expect(parsed.events).toHaveLength(2);
		expect(parsed.warnings).toContain("Event 2: only cuts are imported.");
	});

	test("reads a drop-frame FCM line as a warning about non-drop timecode", () => {
		const parsed = parseEdl({
			text: TWO_EVENT_EDL.replace("FCM: NON-DROP FRAME", "FCM: DROP FRAME"),
			fps: 30,
		});
		if (!parsed.ok) throw new Error(parsed.error);

		expect(parsed.warnings).toEqual(["Drop-frame timecode read as non-drop."]);
	});

	test("drops audio-only events with a single warning", () => {
		const parsed = parseEdl({
			text: [
				"TITLE: Audio",
				"FCM: NON-DROP FRAME",
				"",
				"001  AX       V     C        00:00:00:00 00:00:01:00 01:00:00:00 01:00:01:00",
				"002  AX       A     C        00:00:01:00 00:00:02:00 01:00:01:00 01:00:02:00",
				"003  AX       A     C        00:00:02:00 00:00:03:00 01:00:02:00 01:00:03:00",
			].join("\n"),
			fps: 30,
		});
		if (!parsed.ok) throw new Error(parsed.error);

		expect(parsed.events).toHaveLength(1);
		expect(parsed.events[0]?.track).toBe("V");
		expect(parsed.warnings).toEqual(["Audio-only events are not imported."]);
	});

	test("rejects an EDL over five million characters", () => {
		const parsed = parseEdl({ text: "x".repeat(5_000_001), fps: 30 });

		expect(parsed).toEqual({ ok: false, error: "This EDL is too large." });
	});

	test("rejects text with no events in it", () => {
		const parsed = parseEdl({ text: "", fps: 30 });

		expect(parsed).toEqual({
			ok: false,
			error: "No edit events found in this EDL.",
		});
	});
});

describe("edlToOtio", () => {
	test("round trips a two-clip edit, gap and all", () => {
		const parsed = parseEdl({ text: TWO_CLIP_EDL, fps: 30 });
		if (!parsed.ok) throw new Error(parsed.error);
		const assets: ImportMediaAsset[] = [
			{ id: "media-a", name: "A.mp4", type: "video" },
			{ id: "media-b", name: "B.mp4", type: "video" },
		];
		const imported = importOtioTimeline({
			timeline: edlToOtio({
				title: parsed.title,
				events: parsed.events,
				fps: 30,
			}),
			mediaAssets: assets,
			makeId: makeIds(),
		});

		expect(imported.unmatched).toEqual([]);
		const elements = imported.scene.tracks.main.elements;
		expect(elements).toHaveLength(2);

		const [first, second] = elements;
		// 00:00:01:00-00:00:03:00 of A.mp4 at record zero.
		expect(first?.startTime).toBeLessThanOrEqual(FRAME);
		expect(Math.abs((first?.duration ?? 0) - 240_000)).toBeLessThanOrEqual(
			FRAME,
		);
		expect(Math.abs((first?.trimStart ?? 0) - 120_000)).toBeLessThanOrEqual(
			FRAME,
		);
		// A one-second hole, then B.mp4 from the top of its source.
		expect(Math.abs((second?.startTime ?? 0) - 360_000)).toBeLessThanOrEqual(
			FRAME,
		);
		expect(Math.abs((second?.duration ?? 0) - 120_000)).toBeLessThanOrEqual(
			FRAME,
		);
		expect(second?.trimStart).toBeLessThanOrEqual(FRAME);
	});

	test("starts the timeline at the earliest record time", () => {
		const parsed = parseEdl({ text: TWO_EVENT_EDL, fps: 30 });
		if (!parsed.ok) throw new Error(parsed.error);

		const timeline = edlToOtio({
			title: parsed.title,
			events: parsed.events,
			fps: 30,
		});
		const track = timeline.tracks.children[0];
		const tracks = timeline.tracks.children;

		expect(track?.kind).toBe("Video");
		expect(tracks).toHaveLength(1);
		expect(track?.children).toHaveLength(3);
		// Clip, the one-second hole to the next record time, then clip.
		expect(track?.children[0]?.OTIO_SCHEMA).toBe("Clip.2");
		expect(track?.children[1]?.OTIO_SCHEMA).toBe("Gap.1");
		expect(track?.children[2]?.OTIO_SCHEMA).toBe("Clip.2");
	});
});
