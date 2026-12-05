import { describe, expect, test } from "bun:test";
import {
	collectTextClips,
	findMatches,
	matchCounter,
	replaceAll,
	replaceMatch,
	stepMatch,
	type TextClipRef,
} from "../find-replace";

const tracks = [
	{
		id: "track-a",
		type: "text",
		elements: [
			{
				id: "a2",
				type: "text",
				startTime: 5,
				params: { content: "NAD boosts" },
			},
			{
				id: "a1",
				type: "text",
				startTime: 1,
				params: { content: "take nad daily" },
			},
		],
	},
	{
		id: "track-b",
		type: "text",
		elements: [
			{ id: "b1", type: "text", startTime: 3, params: { content: "Nadia" } },
			{ id: "b2", type: "text", startTime: 4, params: { content: 42 } },
		],
	},
	{
		id: "video-track",
		type: "video",
		elements: [{ id: "v1", type: "video", startTime: 0 }],
	},
];

const clip = ({
	trackId,
	elementId,
	startTime,
	content,
}: TextClipRef): TextClipRef => ({
	trackId,
	elementId,
	startTime,
	content,
});

describe("collectTextClips", () => {
	test("returns only text clips and orders them by startTime", () => {
		expect(collectTextClips({ tracks })).toEqual([
			clip({
				trackId: "track-a",
				elementId: "a1",
				startTime: 1,
				content: "take nad daily",
			}),
			clip({
				trackId: "track-b",
				elementId: "b1",
				startTime: 3,
				content: "Nadia",
			}),
			clip({
				trackId: "track-a",
				elementId: "a2",
				startTime: 5,
				content: "NAD boosts",
			}),
		]);
	});

	test("breaks startTime ties by track order, then element order", () => {
		const tied = [
			{
				id: "second-track",
				type: "text",
				elements: [
					{
						id: "s1",
						type: "text",
						startTime: 1,
						params: { content: "B" },
					},
				],
			},
			{
				id: "first-track",
				type: "text",
				elements: [
					{ id: "f1", type: "text", startTime: 1, params: { content: "A1" } },
					{ id: "f2", type: "text", startTime: 1, params: { content: "A2" } },
				],
			},
		];

		expect(
			collectTextClips({ tracks: tied }).map((entry) => entry.elementId),
		).toEqual(["s1", "f1", "f2"]);
	});
});

describe("findMatches", () => {
	test("finds case-insensitive hits with their offsets", () => {
		const clips = collectTextClips({ tracks });

		expect(findMatches({ clips, query: "nad" })).toEqual([
			{ trackId: "track-a", elementId: "a1", index: 5, length: 3 },
			{ trackId: "track-b", elementId: "b1", index: 0, length: 3 },
			{ trackId: "track-a", elementId: "a2", index: 0, length: 3 },
		]);
	});

	test('"na" counts "Nadia" once per occurrence', () => {
		const clips = [
			clip({
				trackId: "track-b",
				elementId: "b1",
				startTime: 0,
				content: "Nadia",
			}),
		];

		expect(findMatches({ clips, query: "NA" })).toEqual([
			{ trackId: "track-b", elementId: "b1", index: 0, length: 2 },
		]);
	});

	test("an empty query has no matches", () => {
		expect(
			findMatches({ clips: collectTextClips({ tracks }), query: "" }),
		).toEqual([]);
	});

	test("does not overlap repeated characters", () => {
		const clips = [
			clip({ trackId: "t", elementId: "e", startTime: 0, content: "aaaa" }),
		];

		expect(findMatches({ clips, query: "aa" })).toEqual([
			{ trackId: "t", elementId: "e", index: 0, length: 2 },
			{ trackId: "t", elementId: "e", index: 2, length: 2 },
		]);
	});
});

describe("replaceAll", () => {
	test("replaces every hit and returns one entry per changed clip", () => {
		const patches = replaceAll({
			clips: collectTextClips({ tracks }),
			query: "nad",
			replacement: "NAD+",
		});

		expect(patches).toEqual([
			{
				trackId: "track-a",
				elementId: "a1",
				content: "take NAD+ daily",
			},
			{ trackId: "track-b", elementId: "b1", content: "NAD+ia" },
			{
				trackId: "track-a",
				elementId: "a2",
				content: "NAD+ boosts",
			},
		]);
	});

	test("returns nothing when there are no hits", () => {
		expect(
			replaceAll({
				clips: collectTextClips({ tracks }),
				query: "zzz",
				replacement: "x",
			}),
		).toEqual([]);
	});

	test("keeps line breaks in the content", () => {
		const clips = [
			clip({
				trackId: "t",
				elementId: "e",
				startTime: 0,
				content: "line one\nnad here",
			}),
		];

		expect(replaceAll({ clips, query: "nad", replacement: "NAD+" })).toEqual([
			{
				trackId: "t",
				elementId: "e",
				content: "line one\nNAD+ here",
			},
		]);
	});
});

describe("replaceMatch", () => {
	test("changes only the current hit's clip", () => {
		const clips = collectTextClips({ tracks });
		const matches = findMatches({ clips, query: "nad" });

		expect(
			replaceMatch({ clips, matches, current: 1, replacement: "NAD+" }),
		).toEqual({
			trackId: "track-b",
			elementId: "b1",
			content: "NAD+ia",
		});
	});

	test("returns null when current is out of range", () => {
		const clips = collectTextClips({ tracks });
		const matches = findMatches({ clips, query: "nad" });

		expect(
			replaceMatch({ clips, matches, current: 99, replacement: "NAD+" }),
		).toBeNull();
	});
});

describe("matchCounter", () => {
	test("shows the one-based position over the total", () => {
		expect(matchCounter({ current: 0, total: 12 })).toBe("1/12");
	});

	test("shows 0/0 with no matches", () => {
		expect(matchCounter({ current: 0, total: 0 })).toBe("0/0");
	});
});

describe("stepMatch", () => {
	test("wraps forward from the last hit to the first", () => {
		expect(stepMatch({ current: 11, total: 12, direction: 1 })).toBe(0);
	});

	test("wraps backward from the first hit to the last", () => {
		expect(stepMatch({ current: 0, total: 12, direction: -1 })).toBe(11);
	});
});
