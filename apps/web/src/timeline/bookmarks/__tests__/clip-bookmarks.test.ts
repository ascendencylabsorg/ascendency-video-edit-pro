import { describe, expect, test } from "bun:test";
import {
	CLIP_BOOKMARK_COLOR,
	CLIP_BOOKMARK_NOTE,
	clipStartTicks,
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

describe("clip bookmark constants", () => {
	test("names and colours clip bookmarks", () => {
		expect(CLIP_BOOKMARK_NOTE).toBe("Clip");
		expect(CLIP_BOOKMARK_COLOR).toBe("#A78BFA");
	});
});
