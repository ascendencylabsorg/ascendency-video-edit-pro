import { describe, expect, test } from "bun:test";
import {
	INTERVAL_BOOKMARK_NOTE,
	INTERVAL_BOOKMARK_SECONDS,
	intervalBookmarkTicks,
	isIntervalBookmark,
} from "../interval";

const PER_SECOND = 120_000;
const s = (seconds: number): number => seconds * PER_SECOND;

describe("intervalBookmarkTicks", () => {
	test("marks 0 and 10 s on a 20 s timeline", () => {
		expect(intervalBookmarkTicks({ totalTicks: s(20) })).toEqual([0, s(10)]);
	});

	test("excludes the timeline end but includes the tick just before it", () => {
		expect(intervalBookmarkTicks({ totalTicks: s(20) + 1 })).toEqual([
			0,
			s(10),
			s(20),
		]);
	});

	test("marks only the start on a timeline shorter than one interval", () => {
		expect(intervalBookmarkTicks({ totalTicks: s(5) })).toEqual([0]);
	});

	test("returns an empty array for an empty timeline", () => {
		expect(intervalBookmarkTicks({ totalTicks: 0 })).toEqual([]);
	});

	test("honours a fractional interval", () => {
		expect(
			intervalBookmarkTicks({ totalTicks: s(6), everySeconds: 2.5 }),
		).toEqual([0, s(2.5), s(5)]);
	});

	test("returns an empty array for a zero interval", () => {
		expect(
			intervalBookmarkTicks({ totalTicks: s(10), everySeconds: 0 }),
		).toEqual([]);
	});
});

describe("interval bookmark constants", () => {
	test("names the interval bookmarks", () => {
		expect(INTERVAL_BOOKMARK_SECONDS).toBe(10);
		expect(INTERVAL_BOOKMARK_NOTE).toBe("Every 10 s");
	});
});

describe("isIntervalBookmark", () => {
	test("matches the interval bookmark note", () => {
		expect(isIntervalBookmark({ note: "Every 10 s" })).toBe(true);
	});

	test("rejects another bookmark note", () => {
		expect(isIntervalBookmark({ note: "Clip" })).toBe(false);
	});

	test("rejects a missing note", () => {
		expect(isIntervalBookmark({})).toBe(false);
		expect(isIntervalBookmark({ note: undefined })).toBe(false);
	});

	test("is case sensitive", () => {
		expect(isIntervalBookmark({ note: "every 10 s" })).toBe(false);
	});
});
