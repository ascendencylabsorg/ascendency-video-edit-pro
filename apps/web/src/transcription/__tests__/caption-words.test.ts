import { describe, expect, test } from "bun:test";
import { buildCaptionChunks } from "../caption";
import type { TranscriptionSegment } from "../types";

describe("buildCaptionChunks with real word timings", () => {
	const segment: TranscriptionSegment = {
		text: "one two three four five",
		start: 0,
		end: 10,
		words: [
			{ text: "one", start: 0.2, end: 0.3 },
			{ text: "two", start: 0.35, end: 0.6 },
			{ text: "three", start: 2.1, end: 2.2 },
			{ text: "four", start: 2.3, end: 2.5 },
			{ text: "five", start: 4, end: 4.3 },
		],
	};

	test("chunks start at the first word and end at the last, without interpolating", () => {
		const captions = buildCaptionChunks({
			segments: [segment],
			wordsPerChunk: 2,
			minDuration: 0,
			maxEnd: 10,
		});
		expect(captions.map((caption) => caption.text)).toEqual([
			"one two",
			"three four",
			"five",
		]);
		expect(captions.map((caption) => caption.startTime)).toEqual([0.2, 2.1, 4]);
		expect(captions[0].startTime + captions[0].duration).toBeCloseTo(0.6, 9);
		expect(captions[1].startTime + captions[1].duration).toBeCloseTo(2.5, 9);
		expect(captions[2].startTime + captions[2].duration).toBeCloseTo(4.3, 9);
	});

	test("fast speech keeps word boundaries across many chunks, with no drift or overlaps", () => {
		const words = Array.from({ length: 200 }, (_, index) => ({
			text: `w${index}`,
			start: index / 10,
			end: (index + 1) / 10,
		}));
		const captions = buildCaptionChunks({
			segments: [
				{
					text: words.map((word) => word.text).join(" "),
					start: 0,
					end: 20,
					words,
				},
			],
			wordsPerChunk: 3,
			maxEnd: 20,
		});
		expect(captions).toHaveLength(67);
		captions.forEach((caption, index) => {
			expect(caption.startTime).toBeCloseTo(words[index * 3].start, 9);
			expect(caption.startTime + caption.duration).toBeCloseTo(
				words[Math.min(index * 3 + 2, 199)].end,
				9,
			);
			if (index > 0) {
				const previous = captions[index - 1];
				expect(caption.startTime).toBeGreaterThanOrEqual(
					previous.startTime + previous.duration - 1e-9,
				);
			}
		});
	});

	test("the minimum uses only following silence and stops at the next word chunk or maxEnd", () => {
		const captions = buildCaptionChunks({
			segments: [segment],
			wordsPerChunk: 2,
			minDuration: 3,
			maxEnd: 4.4,
		});
		expect(captions.map((caption) => caption.startTime)).toEqual([0.2, 2.1, 4]);
		expect(captions[0].startTime + captions[0].duration).toBeCloseTo(2.1, 9);
		expect(captions[1].startTime + captions[1].duration).toBeCloseTo(4, 9);
		expect(captions[2].startTime + captions[2].duration).toBeCloseTo(4.4, 9);
	});

	test("word timings cannot extend captions past maxEnd", () => {
		const captions = buildCaptionChunks({
			segments: [segment],
			wordsPerChunk: 2,
			minDuration: 0,
			maxEnd: 2.4,
		});
		expect(captions).toHaveLength(2);
		expect(captions[1].startTime).toBe(2.1);
		expect(captions[1].startTime + captions[1].duration).toBeCloseTo(2.4, 9);
	});

	test("phrase-only and empty-word segments retain their existing timing fallback", () => {
		const phrase = { text: "one two three four", start: 10, end: 12 };
		const options = { wordsPerChunk: 2, minDuration: 0, maxEnd: 12 };
		const expected = [
			{ text: "one two", startTime: 10, duration: 1 },
			{ text: "three four", startTime: 11, duration: 1 },
		];
		expect(buildCaptionChunks({ ...options, segments: [phrase] })).toEqual(
			expected,
		);
		expect(
			buildCaptionChunks({ ...options, segments: [{ ...phrase, words: [] }] }),
		).toEqual(expected);
	});

	test("mixed real-word and phrase segments remain ordered and inputs are not mutated", () => {
		const segments = [{ text: "later phrase", start: 12, end: 14 }, segment];
		const before = structuredClone(segments);
		const captions = buildCaptionChunks({
			segments,
			wordsPerChunk: 2,
			minDuration: 0,
			maxEnd: 14,
		});
		expect(captions.map((caption) => caption.text)).toEqual([
			"one two",
			"three four",
			"five",
			"later phrase",
		]);
		expect(captions.map((caption) => caption.startTime)).toEqual([
			0.2, 2.1, 4, 12,
		]);
		expect(segments).toEqual(before);
	});
});
