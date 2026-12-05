import { describe, expect, test } from "bun:test";
import { findPhraseMatches, flattenMatches } from "..";

const words = (...texts: string[]) => texts.map((text) => ({ text }));

const spoken = words(" So", " we", " train", " today.", " We", " train,");

describe("findPhraseMatches", () => {
	test("finds every run that spells a multi-word query", () => {
		expect(findPhraseMatches({ words: spoken, query: "we train" })).toEqual([
			[1, 2],
			[4, 5],
		]);
	});

	test("matches case and edge punctuation regardless", () => {
		expect(findPhraseMatches({ words: spoken, query: "TRAIN" })).toEqual([
			[2],
			[5],
		]);
	});

	test("returns nothing for a blank query", () => {
		expect(findPhraseMatches({ words: spoken, query: "  " })).toEqual([]);
		expect(findPhraseMatches({ words: spoken, query: "" })).toEqual([]);
	});

	test("matches a query that spans two words", () => {
		expect(findPhraseMatches({ words: spoken, query: "train today" })).toEqual([
			[2, 3],
		]);
	});

	test("returns non-overlapping runs only", () => {
		expect(
			findPhraseMatches({ words: words("a", "a", "a"), query: "a a" }),
		).toEqual([[0, 1]]);
	});

	test("returns nothing when a part is missing", () => {
		expect(findPhraseMatches({ words: spoken, query: "we drive" })).toEqual([]);
		expect(findPhraseMatches({ words: [], query: "we" })).toEqual([]);
	});
});

describe("flattenMatches", () => {
	test("returns ascending, unique indices", () => {
		expect(flattenMatches({ matches: [[4, 5], [1, 2], [2]] })).toEqual([
			1, 2, 4, 5,
		]);
	});

	test("returns nothing when there are no matches", () => {
		expect(flattenMatches({ matches: [] })).toEqual([]);
	});
});
