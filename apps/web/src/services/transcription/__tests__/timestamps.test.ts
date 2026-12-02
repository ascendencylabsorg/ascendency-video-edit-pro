import { describe, expect, test } from "bun:test";
import { buildCaptionChunks } from "@/transcription/caption";
import {
	mapWordSegments,
	transcribeWithWordTimestamps,
	type TimestampOutput,
} from "../timestamps";

// Hand-built in the exact shape documented in Transformers.js 3.8.1,
// src/pipelines.js:1693-1705; public output is flat chunks, not nested words.
const wordOutput: TimestampOutput = {
	text: " And so my fellow Americans",
	chunks: [
		{ text: " And", timestamp: [0, 0.78] },
		{ text: " so", timestamp: [0.78, 1.06] },
		{ text: " my", timestamp: [1.06, 1.46] },
		{ text: " fellow", timestamp: [1.46, 2.12] },
		{ text: " Americans", timestamp: [2.12, 3.4] },
	],
};
const phraseOutput: TimestampOutput = {
	text: " And so my fellow Americans",
	chunks: [{ text: " And so my fellow Americans", timestamp: [0, 3.4] }],
};

describe("Transformers.js word timestamp mapping", () => {
	test("preserves model spacing through captions for English and Unicode-split words", () => {
		const fixtures: TimestampOutput[] = [
			wordOutput,
			{
				text: "你好世界",
				chunks: [
					{ text: "你", timestamp: [0, 0.2] },
					{ text: "好", timestamp: [0.2, 0.4] },
					{ text: "世界", timestamp: [0.4, 0.8] },
				],
			},
			{
				text: "你好 friend",
				chunks: [
					{ text: "你", timestamp: [0, 0.2] },
					{ text: "好", timestamp: [0.2, 0.4] },
					{ text: " friend", timestamp: [0.4, 0.8] },
				],
			},
		];
		for (const result of fixtures) {
			const segments = mapWordSegments({ result, audioDuration: 4 });
			expect(segments).toBeDefined();
			const captions = buildCaptionChunks({
				segments: segments ?? [],
				wordsPerChunk: 5,
				minDuration: 0,
			});
			expect(captions[0].text).toBe(result.text.trim());
		}
	});

	test("maps real endpoints without interpolation or mutating the library output", () => {
		const original = structuredClone(wordOutput);
		expect(mapWordSegments({ result: wordOutput, audioDuration: 4 })).toEqual([
			{
				text: wordOutput.text,
				start: 0,
				end: 3.4,
				words: [
					{ text: " And", start: 0, end: 0.78 },
					{ text: " so", start: 0.78, end: 1.06 },
					{ text: " my", start: 1.06, end: 1.46 },
					{ text: " fellow", start: 1.46, end: 2.12 },
					{ text: " Americans", start: 2.12, end: 3.4 },
				],
			},
		]);
		expect(wordOutput).toEqual(original);
	});

	test("uses already merged global times across the 30-second window boundary", () => {
		const result: TimestampOutput = {
			text: " before after",
			chunks: [
				{ text: " before", timestamp: [29.4, 29.9] },
				{ text: " after", timestamp: [30.3, 31.2] },
			],
		};
		expect(mapWordSegments({ result, audioDuration: 40 })?.[0].words).toEqual([
			{ text: " before", start: 29.4, end: 29.9 },
			{ text: " after", start: 30.3, end: 31.2 },
		]);
	});

	test("clamps negative, overlapping, reversed and overrun endpoints in text order", () => {
		const result: TimestampOutput = {
			text: " a b c d",
			chunks: [
				{ text: " a", timestamp: [-1, 0.5] },
				{ text: " b", timestamp: [0.3, 0.2] },
				{ text: " c", timestamp: [0.8, 2] },
				{ text: " d", timestamp: [3, 4] },
			],
		};
		expect(mapWordSegments({ result, audioDuration: 1 })?.[0].words).toEqual([
			{ text: " a", start: 0, end: 0.5 },
			{ text: " b", start: 0.5, end: 0.5 },
			{ text: " c", start: 0.8, end: 1 },
			{ text: " d", start: 1, end: 1 },
		]);
	});

	test("does not invent word endpoints for missing, non-finite or phrase-only chunks", () => {
		for (const timestamp of [
			[null, 1],
			[0, null],
			[NaN, 1],
			[0, Infinity],
		] satisfies [number | null, number | null][]) {
			expect(
				mapWordSegments({
					result: { text: " word", chunks: [{ text: " word", timestamp }] },
					audioDuration: 2,
				}),
			).toBeUndefined();
		}
		expect(
			mapWordSegments({ result: phraseOutput, audioDuration: 4 }),
		).toBeUndefined();
		expect(
			mapWordSegments({
				result: { text: "words without times" },
				audioDuration: 4,
			}),
		).toBeUndefined();
	});
});

describe("word timestamp fallback", () => {
	test("successful word output (including batched library result) requires only one pass", async () => {
		const calls: ("word" | true)[] = [];
		const result = await transcribeWithWordTimestamps({
			audioDuration: 4,
			transcribe: async ({ returnTimestamps }) => {
				calls.push(returnTimestamps);
				return [wordOutput];
			},
		});
		expect(calls).toEqual(["word"]);
		expect(result?.segments[0].words).toHaveLength(5);
	});

	test("alignment failure retries phrases and omits words", async () => {
		const calls: ("word" | true)[] = [];
		const result = await transcribeWithWordTimestamps({
			audioDuration: 4,
			transcribe: async ({ returnTimestamps }) => {
				calls.push(returnTimestamps);
				if (returnTimestamps === "word")
					throw new Error("Model generation config has no `alignment_heads`");
				return phraseOutput;
			},
		});
		expect(calls).toEqual(["word", true]);
		expect(result).toEqual({
			text: phraseOutput.text,
			segments: [{ text: phraseOutput.text, start: 0, end: 3.4 }],
		});
		expect(result?.segments[0]).not.toHaveProperty("words");
	});

	test("missing, empty, incomplete or silently ignored word output retries phrases", async () => {
		const unavailable: TimestampOutput[] = [
			{ text: wordOutput.text },
			{ text: wordOutput.text, chunks: [] },
			{ text: " word", chunks: [{ text: " word", timestamp: [0, null] }] },
			phraseOutput,
		];
		for (const output of unavailable) {
			const calls: ("word" | true)[] = [];
			const result = await transcribeWithWordTimestamps({
				audioDuration: 4,
				transcribe: async ({ returnTimestamps }) => {
					calls.push(returnTimestamps);
					return returnTimestamps === "word" ? output : phraseOutput;
				},
			});
			expect(calls).toEqual(["word", true]);
			expect(result?.segments[0]).not.toHaveProperty("words");
		}
	});

	test("phrase fallback retains the existing null-end behavior", async () => {
		const result = await transcribeWithWordTimestamps({
			audioDuration: 4,
			transcribe: async () => ({
				text: " last words",
				chunks: [{ text: " last words", timestamp: [3, null] }],
			}),
		});
		expect(result?.segments).toEqual([
			{ text: " last words", start: 3, end: 3 },
		]);
	});

	test("an empty transcript is successful silence without a second pass", async () => {
		let calls = 0;
		const result = await transcribeWithWordTimestamps({
			audioDuration: 4,
			transcribe: async () => {
				calls += 1;
				return { text: "", chunks: [] };
			},
		});
		expect(calls).toBe(1);
		expect(result).toEqual({ text: "", segments: [] });
	});

	test("a failed phrase retry preserves text already decoded in the word pass", async () => {
		const result = await transcribeWithWordTimestamps({
			audioDuration: 4,
			transcribe: async ({ returnTimestamps }) => {
				if (returnTimestamps === true) throw new Error("retry failed");
				return { text: "decoded text" };
			},
		});
		expect(result).toEqual({ text: "decoded text", segments: [] });
	});

	test("genuine transcription failure still propagates when both passes fail", async () => {
		await expect(
			transcribeWithWordTimestamps({
				audioDuration: 4,
				transcribe: async () => {
					throw new Error("out of memory");
				},
			}),
		).rejects.toThrow("out of memory");
	});

	test("cancellation after word failure prevents a phrase retry", async () => {
		let cancelled = false;
		let calls = 0;
		const result = await transcribeWithWordTimestamps({
			audioDuration: 4,
			isCancelled: () => cancelled,
			transcribe: async () => {
				calls += 1;
				cancelled = true;
				throw new Error("alignment failed");
			},
		});
		expect(calls).toBe(1);
		expect(result).toBeUndefined();
	});
});
