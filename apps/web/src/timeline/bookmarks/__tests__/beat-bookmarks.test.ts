import { describe, expect, test } from "bun:test";
import type { Bookmark } from "@/timeline";
import type { MediaTime } from "@/wasm";
import {
	BEAT_BOOKMARK_COLOR,
	BEAT_BOOKMARK_NOTE,
	beatTimesOnTimeline,
	mergeBeatBookmarks,
	snapTicksToFrame,
} from "../beat-bookmarks";

const PER_SECOND = 120_000;
const s = (seconds: number): number => seconds * PER_SECOND;

const fps30 = { numerator: 30, denominator: 1 };
const fps2997 = { numerator: 30000, denominator: 1001 };

// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- MediaTime is a plain number at runtime.
const ticks = (value: number): MediaTime => value as MediaTime;
const bookmark = ({
	time,
	...rest
}: { time: number } & Omit<Bookmark, "time">): Bookmark => ({
	...rest,
	time: ticks(time),
});

describe("snapTicksToFrame", () => {
	test("rounds a tick position down to the nearest frame", () => {
		expect(snapTicksToFrame({ ticks: 1000, fps: fps30 })).toBe(0);
	});

	test("rounds a tick position up to the nearest frame", () => {
		expect(snapTicksToFrame({ ticks: 2000, fps: fps30 })).toBe(4000);
	});

	test("handles a non-integer frame rate", () => {
		expect(snapTicksToFrame({ ticks: PER_SECOND, fps: fps2997 })).toBe(120_120);
	});
});

describe("beatTimesOnTimeline", () => {
	test("maps source seconds onto timeline ticks", () => {
		const times = beatTimesOnTimeline({
			beats: [0, 0.5, 1, 1.5],
			startTime: s(10),
			duration: s(2),
			trimStart: 0,
			rate: 1,
			every: 1,
			fps: fps30,
		});
		expect(times).toEqual([s(10), s(10.5), s(11), s(11.5)]);
	});

	test("drops beats trimmed off the front of the clip", () => {
		const times = beatTimesOnTimeline({
			beats: [0, 0.5, 1, 1.5],
			startTime: s(10),
			duration: s(2),
			trimStart: s(0.5),
			rate: 1,
			every: 1,
			fps: fps30,
		});
		expect(times).toEqual([s(10), s(10.5), s(11)]);
	});

	test("divides beat spacing by the retime rate", () => {
		const times = beatTimesOnTimeline({
			beats: [0, 1, 2],
			startTime: s(10),
			duration: s(2),
			trimStart: 0,
			rate: 2,
			every: 1,
			fps: fps30,
		});
		expect(times).toEqual([s(10), s(10.5), s(11)]);
	});

	test("keeps every Nth beat by its original index", () => {
		const everyTwo = beatTimesOnTimeline({
			beats: [0, 0.5, 1, 1.5, 2],
			startTime: s(10),
			duration: s(2),
			trimStart: 0,
			rate: 1,
			every: 2,
			fps: fps30,
		});
		expect(everyTwo).toEqual([s(10), s(11)]);

		const everyFour = beatTimesOnTimeline({
			beats: [0, 0.25, 0.5, 0.75, 1],
			startTime: s(10),
			duration: s(2),
			trimStart: 0,
			rate: 1,
			every: 4,
			fps: fps30,
		});
		expect(everyFour).toEqual([s(10), s(11)]);
	});

	test("excludes a beat landing exactly on the end of the clip", () => {
		const times = beatTimesOnTimeline({
			beats: [0, 2],
			startTime: s(10),
			duration: s(2),
			trimStart: 0,
			rate: 1,
			every: 1,
			fps: fps30,
		});
		expect(times).toEqual([s(10)]);
	});

	test("collapses two beats that snap to the same frame", () => {
		const times = beatTimesOnTimeline({
			beats: [0, 0.001],
			startTime: s(10),
			duration: s(2),
			trimStart: 0,
			rate: 1,
			every: 1,
			fps: fps30,
		});
		expect(times).toEqual([s(10)]);
	});

	test("rejects a non-positive or non-finite rate", () => {
		expect(() =>
			beatTimesOnTimeline({
				beats: [0],
				startTime: s(0),
				duration: s(1),
				trimStart: 0,
				rate: 0,
				every: 1,
				fps: fps30,
			}),
		).toThrow(RangeError);

		expect(() =>
			beatTimesOnTimeline({
				beats: [0],
				startTime: s(0),
				duration: s(1),
				trimStart: 0,
				rate: Number.NaN,
				every: 1,
				fps: fps30,
			}),
		).toThrow(RangeError);
	});
});

describe("mergeBeatBookmarks", () => {
	test("keeps existing bookmarks and adds only the missing beat times", () => {
		const bookmarks = [
			bookmark({ time: s(10), note: "Intro", color: "#123456" }),
		];
		const times = [s(12), s(10), s(11)];

		const merged = mergeBeatBookmarks({ bookmarks, times });

		expect(merged).toEqual([
			{ time: ticks(s(10)), note: "Intro", color: "#123456" },
			{
				time: ticks(s(11)),
				note: BEAT_BOOKMARK_NOTE,
				color: BEAT_BOOKMARK_COLOR,
			},
			{
				time: ticks(s(12)),
				note: BEAT_BOOKMARK_NOTE,
				color: BEAT_BOOKMARK_COLOR,
			},
		]);
		expect(merged.length).toBe(3);
	});

	test("returns an ascending array and does not mutate its inputs", () => {
		const bookmarks = [bookmark({ time: s(20) }), bookmark({ time: s(5) })];
		const times = [s(15), s(5)];
		const bookmarksCopy = structuredClone(bookmarks);
		const timesCopy = structuredClone(times);

		const merged = mergeBeatBookmarks({ bookmarks, times });

		expect(merged.map((entry) => entry.time)).toEqual([
			ticks(s(5)),
			ticks(s(15)),
			ticks(s(20)),
		]);
		expect(bookmarks).toEqual(bookmarksCopy);
		expect(times).toEqual(timesCopy);
	});

	test("adds nothing when every beat already has a bookmark", () => {
		const bookmarks = [bookmark({ time: s(10) }), bookmark({ time: s(11) })];

		const merged = mergeBeatBookmarks({ bookmarks, times: [s(11), s(10)] });

		expect(merged).toEqual(bookmarks);
		expect(merged).not.toBe(bookmarks);
	});

	test("uses the given note and colour for added bookmarks", () => {
		const merged = mergeBeatBookmarks({
			bookmarks: [],
			times: [s(10)],
			note: "Shot",
			color: "#38BDF8",
		});

		expect(merged).toEqual([
			{ time: ticks(s(10)), note: "Shot", color: "#38BDF8" },
		]);
	});
});
