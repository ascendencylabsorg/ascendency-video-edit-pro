import { describe, expect, test } from "bun:test";
import type {
	TranscriptionResult,
	TranscriptionWord,
} from "@/transcription/types";
import { toggleRange, toggleWord, wordsFromResult } from "..";

const word = ({ text, start, end }: TranscriptionWord): TranscriptionWord => ({
	text,
	start,
	end,
});

const result = ({
	segments,
}: {
	segments: TranscriptionResult["segments"];
}): TranscriptionResult => ({ text: "", segments, language: "en" });

describe("wordsFromResult", () => {
	test("flattens every segment's words into time order", () => {
		const out = wordsFromResult({
			result: result({
				segments: [
					{
						text: "today we train",
						start: 1,
						end: 2.2,
						words: [
							word({ text: " we", start: 1.5, end: 1.7 }),
							word({ text: " train", start: 1.8, end: 2.2 }),
						],
					},
					{
						text: "So um",
						start: 0,
						end: 0.7,
						words: [
							word({ text: " So", start: 0, end: 0.3 }),
							word({ text: " um", start: 0.5, end: 0.7 }),
						],
					},
				],
			}),
		});

		expect(out).toEqual([
			word({ text: " So", start: 0, end: 0.3 }),
			word({ text: " um", start: 0.5, end: 0.7 }),
			word({ text: " we", start: 1.5, end: 1.7 }),
			word({ text: " train", start: 1.8, end: 2.2 }),
		]);
	});

	test("drops words whose text is blank", () => {
		const out = wordsFromResult({
			result: result({
				segments: [
					{
						text: "So um today",
						start: 0,
						end: 1.4,
						words: [
							word({ text: " So", start: 0, end: 0.3 }),
							word({ text: "   ", start: 0.4, end: 0.45 }),
							word({ text: " um", start: 0.5, end: 0.7 }),
							word({ text: "", start: 0.8, end: 0.85 }),
							word({ text: " today", start: 0.9, end: 1.4 }),
						],
					},
				],
			}),
		});

		expect(out.map((entry) => entry.text)).toEqual([" So", " um", " today"]);
	});

	test("skips segments that carry no words", () => {
		const out = wordsFromResult({
			result: result({
				segments: [
					{ text: "instrumental", start: 0, end: 1 },
					{
						text: "today",
						start: 1,
						end: 1.4,
						words: [word({ text: " today", start: 1, end: 1.4 })],
					},
				],
			}),
		});

		expect(out).toEqual([word({ text: " today", start: 1, end: 1.4 })]);
	});

	test("estimates words from phrases when no segment has word timings", () => {
		const out = wordsFromResult({
			result: result({
				segments: [
					{ text: " cut the banana", start: 2, end: 3.2 },
					{ text: " Hello there.", start: 0, end: 1.2 },
				],
			}),
		});

		expect(out.map((entry) => entry.text)).toEqual([
			" Hello",
			" there.",
			" cut",
			" the",
			" banana",
		]);
		// "Hello" is 5 of 11 characters of a 1.2 s phrase.
		expect(out[0]?.start).toBeCloseTo(0, 6);
		expect(out[0]?.end).toBeCloseTo((1.2 * 5) / 11, 6);
		expect(out[1]?.end).toBeCloseTo(1.2, 6);
		// "banana" is the last 6 of 12 characters of the 2.0-3.2 s phrase.
		expect(out[4]?.start).toBeCloseTo(2 + (1.2 * 6) / 12, 6);
		expect(out[4]?.end).toBeCloseTo(3.2, 6);
	});

	test("estimates nothing from a phrase with no duration", () => {
		expect(
			wordsFromResult({
				result: result({ segments: [{ text: " hi", start: 1, end: 1 }] }),
			}),
		).toEqual([]);
	});

	test("returns nothing for a result with no speech", () => {
		expect(wordsFromResult({ result: result({ segments: [] }) })).toEqual([]);
	});
});

describe("toggleWord", () => {
	test("adds an index without touching the original set", () => {
		const deleted = new Set([1]);

		const next = toggleWord({ deleted, index: 2 });

		expect([...next]).toEqual([1, 2]);
		expect([...deleted]).toEqual([1]);
	});

	test("removes an index that is already deleted", () => {
		const deleted = new Set([1, 2]);

		const next = toggleWord({ deleted, index: 1 });

		expect([...next]).toEqual([2]);
		expect([...deleted]).toEqual([1, 2]);
	});
});

describe("toggleRange", () => {
	test("deletes an inclusive run forwards", () => {
		const deleted = new Set<number>();

		const next = toggleRange({ deleted, from: 1, to: 3 });

		expect([...next].sort()).toEqual([1, 2, 3]);
		expect([...deleted]).toEqual([]);
	});

	test("deletes an inclusive run backwards", () => {
		const deleted = new Set<number>();

		const next = toggleRange({ deleted, from: 3, to: 1 });

		expect([...next].sort()).toEqual([1, 2, 3]);
		expect([...deleted]).toEqual([]);
	});

	test("restores the run when the far end is already deleted", () => {
		const deleted = new Set([0, 1, 2, 3]);

		const next = toggleRange({ deleted, from: 1, to: 3 });

		expect([...next]).toEqual([0]);
		expect([...deleted].sort()).toEqual([0, 1, 2, 3]);
	});

	test("selects a run then unselects it with a second shift-click", () => {
		const selected = toggleRange({
			deleted: new Set<number>(),
			from: 2,
			to: 4,
		});

		expect([...selected].sort()).toEqual([2, 3, 4]);
		expect([...toggleRange({ deleted: selected, from: 2, to: 4 })]).toEqual([]);
	});
});
