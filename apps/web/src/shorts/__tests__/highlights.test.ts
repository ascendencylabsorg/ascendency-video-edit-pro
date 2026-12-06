import { describe, expect, test } from "bun:test";
import type { TranscriptionWord } from "@/transcription/types";
import { findHighlights, sentenceRanges } from "..";

/**
 * `count` words spread evenly over `start`..`end`, each taking one step. Only
 * the range's last word is punctuated, so the whole range is one sentence
 * unless a silence or punctuation splits it.
 */
function wordsOver({
	count,
	start,
	end,
}: {
	count: number;
	start: number;
	end: number;
}): TranscriptionWord[] {
	const step = (end - start) / count;
	return Array.from({ length: count }, (_, index) => ({
		text: index === count - 1 ? " word." : " word",
		start: start + index * step,
		end: start + (index + 1) * step,
	}));
}

describe("findHighlights", () => {
	test("picks the denser of two blocks", () => {
		const words = [
			...wordsOver({ count: 60, start: 0, end: 20 }),
			...wordsOver({ count: 20, start: 30, end: 50 }),
		];

		const found = findHighlights({ words, options: { count: 1 } });

		expect(found).toHaveLength(1);
		expect(found[0].start).toBeCloseTo(0, 6);
		expect(found[0].end).toBeCloseTo(20, 6);
		expect(found[0].score).toBeCloseTo(3, 6);
	});

	test("every span is between 15 and 60 seconds", () => {
		const words = [
			...wordsOver({ count: 60, start: 0, end: 20 }),
			...wordsOver({ count: 10, start: 22, end: 28 }),
			...wordsOver({ count: 50, start: 30, end: 55 }),
			...wordsOver({ count: 90, start: 60, end: 120 }),
		];

		const found = findHighlights({ words });

		expect(found.length).toBeGreaterThan(0);
		for (const highlight of found) {
			const span = highlight.end - highlight.start;
			expect(span).toBeGreaterThanOrEqual(15);
			expect(span).toBeLessThanOrEqual(60);
		}
	});

	test("returns non-overlapping spans in timeline order", () => {
		const words = [
			...wordsOver({ count: 60, start: 0, end: 20 }),
			...wordsOver({ count: 60, start: 30, end: 50 }),
			...wordsOver({ count: 60, start: 60, end: 80 }),
			...wordsOver({ count: 60, start: 90, end: 110 }),
		];

		const found = findHighlights({ words, options: { count: 3 } });

		expect(found.length).toBeGreaterThan(0);
		for (let index = 1; index < found.length; index += 1) {
			const previous = found[index - 1];
			const current = found[index];
			expect(current.start).toBeGreaterThanOrEqual(previous.start);
			expect(current.start).toBeGreaterThanOrEqual(previous.end);
		}
	});

	test("returns nothing when no span reaches 15 seconds", () => {
		const words = wordsOver({ count: 30, start: 0, end: 10 });

		expect(findHighlights({ words })).toEqual([]);
	});

	test("returns nothing for an empty word list", () => {
		expect(findHighlights({ words: [] })).toEqual([]);
	});

	test("a long silence splits a run so a short can be found", () => {
		const words = [
			...wordsOver({ count: 30, start: 0, end: 30 }),
			// 1.5 s of silence: the block is 70 s long, over the 60 s ceiling,
			// so nothing fits unless this gap ends the first sentence.
			...wordsOver({ count: 40, start: 31.5, end: 70 }),
		];

		expect(sentenceRanges({ words })).toHaveLength(2);

		const found = findHighlights({ words });

		expect(found).toHaveLength(2);
		expect(found[0].start).toBeCloseTo(0, 6);
		expect(found[0].end).toBeCloseTo(30, 6);
		expect(found[1].start).toBeCloseTo(31.5, 6);
		expect(found[1].end).toBeCloseTo(70, 6);
	});
});
