import { describe, expect, test } from "bun:test";
import { findFillerIndices, normaliseWord } from "..";

const words = (...texts: string[]) => texts.map((text) => ({ text }));

describe("normaliseWord", () => {
	test("lower-cases, trims and strips edge punctuation", () => {
		expect(normaliseWord({ text: " Um," })).toBe("um");
		expect(normaliseWord({ text: "UH." })).toBe("uh");
		expect(normaliseWord({ text: "erm" })).toBe("erm");
		expect(normaliseWord({ text: "  Hmm...  " })).toBe("hmm");
	});
});

describe("findFillerIndices", () => {
	test("finds punctuated single fillers", () => {
		expect(findFillerIndices({ words: words(" Um,", "UH.", "erm") })).toEqual([
			0, 1, 2,
		]);
	});

	test("does not match words that merely contain a filler", () => {
		expect(
			findFillerIndices({ words: words("umbrella", "her", "ahead") }),
		).toEqual([]);
	});

	test("does not match a spoken phrase that embeds a filler", () => {
		expect(findFillerIndices({ words: words("umbrella", "thermos") })).toEqual(
			[],
		);
	});

	test('treats comma-marked "like" as a filler but not plain "like"', () => {
		expect(findFillerIndices({ words: words(" like,", "this") })).toEqual([0]);
		expect(findFillerIndices({ words: words("like", " , so") })).toEqual([0]);
		expect(findFillerIndices({ words: words("I", "like", "it") })).toEqual([]);
	});

	test("leaves phrases out unless they are asked for", () => {
		const spoken = words("you", "know", "it", "works");

		expect(findFillerIndices({ words: spoken })).toEqual([]);
		expect(findFillerIndices({ words: spoken, includePhrases: true })).toEqual(
			[0, 1],
		);
	});

	test("selects both indices of each phrase filler", () => {
		const spoken = words("I", "mean", "sort", "of", "kind", "of");

		expect(findFillerIndices({ words: spoken, includePhrases: true })).toEqual(
			[0, 1, 2, 3, 4, 5],
		);
	});

	test("returns ascending, unique indices for overlapping matches", () => {
		const spoken = words("Um,", "like", " , so", "you", "know", "um");

		const out = findFillerIndices({ words: spoken, includePhrases: true });

		expect(out).toEqual([0, 1, 3, 4, 5]);
		expect([...new Set(out)]).toEqual(out);
		expect([...out].sort((left, right) => left - right)).toEqual(out);
	});

	test("returns nothing for an empty word list", () => {
		expect(findFillerIndices({ words: [] })).toEqual([]);
		expect(findFillerIndices({ words: [], includePhrases: true })).toEqual([]);
	});
});
