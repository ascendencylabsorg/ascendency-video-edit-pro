import { describe, expect, test } from "bun:test";
import { transcriptStats, transcriptStatsLabel } from "../stats";

const words = [
	{ start: 0, end: 0.5 },
	{ start: 0.5, end: 1.2 },
	{ start: 1.2, end: 1.4 },
	{ start: 2.0, end: 3.1 },
];

const labelFor = ({
	wordList,
	deleted,
}: {
	wordList: readonly { start: number; end: number }[];
	deleted: Set<number>;
}) =>
	transcriptStatsLabel({
		stats: transcriptStats({ words: wordList, deleted }),
	});

describe("transcriptStats", () => {
	test("counts kept words and the seconds marked for cutting", () => {
		expect(transcriptStats({ words, deleted: new Set([1, 3]) })).toEqual({
			totalWords: 4,
			keptWords: 2,
			cutSeconds: 1.8,
		});
	});

	test("reports nothing to cut when no word is marked", () => {
		expect(transcriptStats({ words, deleted: new Set() })).toEqual({
			totalWords: 4,
			keptWords: 4,
			cutSeconds: 0,
		});
	});

	test("ignores deleted indices outside the word list", () => {
		expect(transcriptStats({ words, deleted: new Set([9]) })).toEqual({
			totalWords: 4,
			keptWords: 4,
			cutSeconds: 0,
		});
	});

	test("handles an empty word list", () => {
		expect(transcriptStats({ words: [], deleted: new Set() })).toEqual({
			totalWords: 0,
			keptWords: 0,
			cutSeconds: 0,
		});
	});
});

describe("transcriptStatsLabel", () => {
	test("describes the cut in words kept and seconds removed", () => {
		expect(labelFor({ wordList: words, deleted: new Set([1, 3]) })).toBe(
			"2 of 4 words kept · 1.8 s to cut",
		);
	});

	test("describes a transcript with nothing marked for cutting", () => {
		expect(labelFor({ wordList: words, deleted: new Set() })).toBe("4 words");
	});

	test("uses the singular for a single word", () => {
		expect(
			labelFor({ wordList: [{ start: 0, end: 0.4 }], deleted: new Set() }),
		).toBe("1 word");
	});

	test("ignores out-of-range deleted indices", () => {
		expect(labelFor({ wordList: words, deleted: new Set([9]) })).toBe(
			"4 words",
		);
	});

	test("handles an empty transcript", () => {
		expect(labelFor({ wordList: [], deleted: new Set() })).toBe("0 words");
	});
});

describe("transcriptStatsLabel with a zero-length cut", () => {
	test("still reports the kept count when the cut words last 0 s", () => {
		const stats = transcriptStats({
			words: [
				{ start: 1, end: 1 },
				{ start: 1, end: 2 },
			],
			deleted: new Set([0]),
		});
		expect(transcriptStatsLabel({ stats })).toBe(
			"1 of 2 words kept · 0.0 s to cut",
		);
	});
});
