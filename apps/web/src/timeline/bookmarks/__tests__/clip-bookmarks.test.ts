import { describe, expect, test } from "bun:test";
import {
	CLIP_BOOKMARK_COLOR,
	CLIP_BOOKMARK_NOTE,
	clipJumpTarget,
	clipStartTicks,
	isClipBookmark,
} from "../clip-bookmarks";

const PER_SECOND = 120_000;
const s = (seconds: number): number => seconds * PER_SECOND;

describe("clipStartTicks", () => {
	test("returns unique clip starts in ascending order", () => {
		const times = clipStartTicks({
			elements: [
				{ startTime: s(2) },
				{ startTime: 0 },
				{ startTime: s(2) },
				{ startTime: s(1) },
			],
		});

		expect(times).toEqual([0, s(1), s(2)]);
	});

	test("returns an empty array when there are no clips", () => {
		expect(clipStartTicks({ elements: [] })).toEqual([]);
	});

	test("does not mutate the input array", () => {
		const elements = [
			{ startTime: s(2) },
			{ startTime: 0 },
			{ startTime: s(1) },
		];
		const snapshot = elements.map((element) => element.startTime);

		clipStartTicks({ elements });

		expect(elements.map((element) => element.startTime)).toEqual(snapshot);
		expect(elements).toHaveLength(3);
	});
});

describe("clipJumpTarget", () => {
	const elements = [
		{ startTime: s(5) },
		{ startTime: 0 },
		{ startTime: s(2) },
		{ startTime: s(2) },
	];

	test("jumps forward to the next clip start", () => {
		expect(
			clipJumpTarget({ elements, currentTicks: 0, direction: "next" }),
		).toBe(s(2));
	});

	test("returns null when there is no clip after the last one", () => {
		expect(
			clipJumpTarget({
				elements,
				currentTicks: s(5),
				direction: "next",
			}),
		).toBeNull();
	});

	test("jumps back to the previous clip start", () => {
		expect(
			clipJumpTarget({
				elements,
				currentTicks: s(5),
				direction: "previous",
			}),
		).toBe(s(2));
	});

	test("returns null when there is no clip before the first one", () => {
		expect(
			clipJumpTarget({ elements, currentTicks: 0, direction: "previous" }),
		).toBeNull();
	});

	test("skips the clip the playhead already sits on", () => {
		expect(
			clipJumpTarget({
				elements,
				currentTicks: s(2) + 1_000,
				direction: "previous",
			}),
		).toBe(0);
	});

	test("returns null when there are no clips", () => {
		expect(
			clipJumpTarget({ elements: [], currentTicks: 0, direction: "next" }),
		).toBeNull();
	});
});

describe("clip bookmark constants", () => {
	test("names and colours clip bookmarks", () => {
		expect(CLIP_BOOKMARK_NOTE).toBe("Clip");
		expect(CLIP_BOOKMARK_COLOR).toBe("#A78BFA");
	});
});

describe("isClipBookmark", () => {
	test("matches the clip bookmark note", () => {
		expect(isClipBookmark({ note: "Clip" })).toBe(true);
	});

	test("rejects the interval bookmark note", () => {
		expect(isClipBookmark({ note: "Every 10 s" })).toBe(false);
	});

	test("rejects a missing note", () => {
		expect(isClipBookmark({})).toBe(false);
	});

	test("is case sensitive", () => {
		expect(isClipBookmark({ note: "clip" })).toBe(false);
	});
});
