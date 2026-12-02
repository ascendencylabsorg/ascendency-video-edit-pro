import { describe, expect, test } from "bun:test";
import { transcriptWords } from "../words";
import type { TranscriptionSegment } from "../types";

describe("transcriptWords", () => {
	test("returns real words in time order with their original segment indices", () => {
		const segments: TranscriptionSegment[] = [
			{
				text: "second",
				start: 5,
				end: 6,
				words: [{ text: "second", start: 5.2, end: 5.8 }],
			},
			{ text: "phrase without words", start: 2, end: 4 },
			{
				text: "first words",
				start: 0,
				end: 2,
				words: [
					{ text: "first", start: 0.2, end: 0.6 },
					{ text: "words", start: 1.1, end: 1.7 },
				],
			},
		];
		const before = structuredClone(segments);
		const result = transcriptWords({ segments });
		expect(result).toEqual([
			{ text: "first", start: 0.2, end: 0.6, segmentIndex: 2 },
			{ text: "words", start: 1.1, end: 1.7, segmentIndex: 2 },
			{ text: "second", start: 5.2, end: 5.8, segmentIndex: 0 },
		]);
		expect(segments).toEqual(before);
		expect(result[0]).not.toBe(segments[2].words?.[0]);
	});

	test("does not fabricate word timings for phrase-only or empty segments", () => {
		expect(transcriptWords({ segments: [] })).toEqual([]);
		expect(
			transcriptWords({
				segments: [
					{ text: "phrase only", start: 0, end: 1 },
					{ text: "empty words", start: 1, end: 2, words: [] },
				],
			}),
		).toEqual([]);
	});
});
