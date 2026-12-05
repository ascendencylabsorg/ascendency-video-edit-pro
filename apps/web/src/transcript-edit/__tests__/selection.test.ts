import { describe, expect, test } from "bun:test";
import { invertSelection, keptWordsText, markedWordsText } from "../selection";

describe("invertSelection", () => {
	test("returns the indices that are not deleted", () => {
		expect(
			[...invertSelection({ count: 5, deleted: new Set([1, 3]) })].sort(
				(left, right) => left - right,
			),
		).toEqual([0, 2, 4]);
	});

	test("selects every index when nothing is deleted", () => {
		expect(
			[...invertSelection({ count: 3, deleted: new Set() })].sort(
				(left, right) => left - right,
			),
		).toEqual([0, 1, 2]);
	});

	test("selects nothing when every index is deleted", () => {
		expect(
			invertSelection({ count: 3, deleted: new Set([0, 1, 2]) }).size,
		).toBe(0);
	});

	test("ignores deleted indices outside the range", () => {
		expect(
			[...invertSelection({ count: 2, deleted: new Set([7]) })].sort(
				(left, right) => left - right,
			),
		).toEqual([0, 1]);
	});

	test("returns an empty set when there are no words", () => {
		expect(invertSelection({ count: 0, deleted: new Set() }).size).toBe(0);
	});

	test("does not mutate the input and returns a different object", () => {
		const deleted = new Set([1, 3]);
		const result = invertSelection({ count: 5, deleted });

		expect(deleted).toEqual(new Set([1, 3]));
		expect(result).not.toBe(deleted);
	});
});

describe("markedWordsText", () => {
	const words = ["So,", "um", " I", "uh", "think"].map((text) => ({ text }));

	test("joins the marked words in ascending index order", () => {
		expect(markedWordsText({ words, deleted: new Set([3, 1]) })).toBe("um uh");
	});

	test("returns an empty string when nothing is marked", () => {
		expect(markedWordsText({ words, deleted: new Set() })).toBe("");
	});

	test("ignores marked indices outside the word list", () => {
		expect(markedWordsText({ words, deleted: new Set([9]) })).toBe("");
	});

	test("trims each marked word", () => {
		expect(markedWordsText({ words, deleted: new Set([2]) })).toBe("I");
	});
});

describe("keptWordsText", () => {
	const words = [" So,", " um,", " this", " works."].map((text) => ({ text }));

	test("joins the unmarked words in ascending index order", () => {
		expect(keptWordsText({ words, deleted: new Set([1]) })).toBe(
			"So, this works.",
		);
	});

	test("returns every word when nothing is marked", () => {
		expect(keptWordsText({ words, deleted: new Set() })).toBe(
			"So, um, this works.",
		);
	});

	test("returns an empty string when every word is marked", () => {
		expect(keptWordsText({ words, deleted: new Set([0, 1, 2, 3]) })).toBe("");
	});

	test("ignores marked indices outside the word list", () => {
		expect(keptWordsText({ words, deleted: new Set([9]) })).toBe(
			"So, um, this works.",
		);
	});

	test("drops words that are only whitespace", () => {
		const sparse = [" So,", "  ", " this"].map((text) => ({ text }));
		expect(keptWordsText({ words: sparse, deleted: new Set() })).toBe(
			"So, this",
		);
	});

	test("does not mutate the deleted set", () => {
		const deleted = new Set([1]);
		keptWordsText({ words, deleted });

		expect(deleted).toEqual(new Set([1]));
	});
});
