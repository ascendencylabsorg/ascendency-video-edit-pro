import { describe, expect, test } from "bun:test";
import type { TranscriptionWord } from "@/transcription/types";
import {
	planTranscriptCut,
	removedRangesFromWords,
	WORD_CUT_DEFAULTS,
} from "..";

const s = 120_000;
const fps30 = { numerator: 30, denominator: 1 };
/** 30 fps is 4000 ticks a frame. */
const frame = 4000;

const word = ({ text, start, end }: TranscriptionWord): TranscriptionWord => ({
	text,
	start,
	end,
});

/** "So um today we train" over 0.0-2.3 s of source audio. */
const transcript = (): TranscriptionWord[] => [
	word({ text: " So", start: 0, end: 0.3 }),
	word({ text: " um", start: 0.5, end: 0.7 }),
	word({ text: " today", start: 0.9, end: 1.4 }),
	word({ text: " we", start: 1.5, end: 1.7 }),
	word({ text: " train", start: 1.8, end: 2.3 }),
];

const range = ({ start, end }: { start: number; end: number }) => ({
	start,
	end,
});

describe("WORD_CUT_DEFAULTS", () => {
	test("pads by 40 ms and ignores removals under 120 ms", () => {
		expect(WORD_CUT_DEFAULTS.padSeconds).toBe(0.04);
		expect(WORD_CUT_DEFAULTS.minGapSeconds).toBe(0.12);
	});
});

describe("removedRangesFromWords", () => {
	test("takes the pause on both sides of a single removed word", () => {
		// End of "So" (0.3) + pad to the start of "today" (0.9) - pad.
		expect(
			removedRangesFromWords({ words: transcript(), deleted: new Set([1]) }),
		).toEqual([range({ start: 0.34, end: 0.86 })]);
	});

	test("merges consecutive deleted words into one cut", () => {
		expect(
			removedRangesFromWords({
				words: transcript(),
				deleted: new Set([1, 2]),
			}),
		).toEqual([range({ start: 0.34, end: 1.46 })]);
	});

	test("starts a leading run at 0 and only pads its right side", () => {
		expect(
			removedRangesFromWords({ words: transcript(), deleted: new Set([0]) }),
		).toEqual([range({ start: 0, end: 0.46 })]);
	});

	test("runs a trailing deletion to the last word's end", () => {
		expect(
			removedRangesFromWords({ words: transcript(), deleted: new Set([4]) }),
		).toEqual([range({ start: 1.74, end: 2.3 })]);
	});

	test("removes nothing when nothing is deleted", () => {
		expect(
			removedRangesFromWords({ words: transcript(), deleted: new Set() }),
		).toEqual([]);
	});

	test("removes the whole take when every word is deleted", () => {
		expect(
			removedRangesFromWords({
				words: transcript(),
				deleted: new Set([0, 1, 2, 3, 4]),
			}),
		).toEqual([range({ start: 0, end: 2.3 })]);
	});

	test("drops a removal shorter than minGapSeconds", () => {
		// 0.49 -> 0.56 is 70 ms of pause, and the pads would leave nothing.
		const words = [
			word({ text: " a", start: 0, end: 0.49 }),
			word({ text: " um", start: 0.5, end: 0.55 }),
			word({ text: " b", start: 0.56, end: 1 }),
		];

		expect(removedRangesFromWords({ words, deleted: new Set([1]) })).toEqual(
			[],
		);
	});

	test("sorts a copy by start and leaves the caller's array alone", () => {
		const words = [
			word({ text: " train", start: 1.8, end: 2.3 }),
			word({ text: " So", start: 0, end: 0.3 }),
			word({ text: " today", start: 0.9, end: 1.4 }),
			word({ text: " um", start: 0.5, end: 0.7 }),
			word({ text: " we", start: 1.5, end: 1.7 }),
		];
		const snapshot = words.map((entry) => ({ ...entry }));

		// Index 1 of the SORTED list is still "um".
		expect(removedRangesFromWords({ words, deleted: new Set([1]) })).toEqual([
			range({ start: 0.34, end: 0.86 }),
		]);
		expect(words).toEqual(snapshot);
	});

	test("honours custom pad and gap options", () => {
		expect(
			removedRangesFromWords({
				words: transcript(),
				deleted: new Set([1]),
				options: { padSeconds: 0, minGapSeconds: 0 },
			}),
		).toEqual([range({ start: 0.3, end: 0.9 })]);
	});

	test("rejects a deleted index outside the word list", () => {
		for (const index of [-1, 5, 1.5]) {
			expect(() =>
				removedRangesFromWords({
					words: transcript(),
					deleted: new Set([index]),
				}),
			).toThrow(RangeError);
		}
	});

	test("rejects bad word times and negative options", () => {
		expect(() =>
			removedRangesFromWords({
				words: [word({ text: " bad", start: 1, end: 0.5 })],
				deleted: new Set([0]),
			}),
		).toThrow(RangeError);

		expect(() =>
			removedRangesFromWords({
				words: [word({ text: " bad", start: 0, end: Number.NaN })],
				deleted: new Set([0]),
			}),
		).toThrow(RangeError);

		expect(() =>
			removedRangesFromWords({
				words: transcript(),
				deleted: new Set([1]),
				options: { padSeconds: -0.01 },
			}),
		).toThrow(RangeError);

		expect(() =>
			removedRangesFromWords({
				words: transcript(),
				deleted: new Set([1]),
				options: { minGapSeconds: -0.01 },
			}),
		).toThrow(RangeError);
	});
});

describe("planTranscriptCut", () => {
	/** A 2.3 s clip that starts at 10 s on the timeline. */
	const clip = (overrides: Record<string, unknown> = {}) => ({
		words: transcript(),
		deleted: new Set<number>(),
		element: { startTime: 10 * s, duration: 2.3 * s, trimStart: 0 },
		fps: fps30,
		...overrides,
	});

	test("keeps the clip whole when no words are deleted", () => {
		expect(planTranscriptCut(clip())).toEqual({
			keep: [{ start: 10 * s, end: 12.3 * s }],
			removedTicks: 0,
		});
	});

	test("splits the clip around the words it removes", () => {
		const { keep, removedTicks } = planTranscriptCut(
			clip({ deleted: new Set([1]) }),
		);

		expect(keep).toEqual([
			{ start: 10 * s, end: 1_240_000 },
			{ start: 1_304_000, end: 12.3 * s },
		]);
		expect(removedTicks).toBe(64_000);
		// The cut sits inside the padded pause either side of "um".
		expect(keep[0].end).toBeGreaterThan(10.3 * s);
		expect(keep[1].start).toBeLessThan(10.9 * s);
	});

	test("lands every boundary on a whole frame", () => {
		const { keep } = planTranscriptCut(clip({ deleted: new Set([1]) }));

		for (const segment of keep) {
			expect(segment.start % frame).toBe(0);
			expect(segment.end % frame).toBe(0);
		}
		expect((12.3 * s) % frame).toBe(0);
	});

	test("halves the offsets at 2x", () => {
		const { keep } = planTranscriptCut(
			clip({
				deleted: new Set([1]),
				element: {
					startTime: 10 * s,
					duration: 2.3 * s,
					trimStart: 0,
					retime: { rate: 2 },
				},
			}),
		);

		// 0.34 s * 120000 / 2 = 20400 ticks -> frame 305 (1220000);
		// 0.86 s -> 51600 ticks -> frame 313 (1252000). Every offset halved.
		expect(keep).toEqual([
			{ start: 10 * s, end: 1_220_000 },
			{ start: 1_252_000, end: 12.3 * s },
		]);
	});

	test("shifts earlier by trimStart and clamps the leading edge", () => {
		const { keep } = planTranscriptCut(
			clip({
				deleted: new Set([1]),
				element: { startTime: 10 * s, duration: 2.3 * s, trimStart: 0.5 * s },
			}),
		);

		// The first kept piece collapses onto the clip start, so only the tail survives.
		expect(keep).toEqual([{ start: 1_244_000, end: 12.3 * s }]);
	});

	test("drops the whole clip when every word is deleted", () => {
		expect(
			planTranscriptCut({ ...clip(), deleted: new Set([0, 1, 2, 3, 4]) }),
		).toEqual({ keep: [], removedTicks: 2.3 * s });
	});

	test("removedTicks is the time the kept segments do not cover", () => {
		const { keep, removedTicks } = planTranscriptCut(
			clip({ deleted: new Set([1, 3]) }),
		);
		const keptTicks = keep.reduce(
			(sum, segment) => sum + (segment.end - segment.start),
			0,
		);

		expect(keep.length).toBe(3);
		expect(removedTicks).toBe(2.3 * s - keptTicks);
	});

	test("rejects bad geometry", () => {
		const cases = [
			{ startTime: Number.NaN, duration: 2.3 * s, trimStart: 0 },
			{ startTime: 10 * s, duration: -1, trimStart: 0 },
			{
				startTime: 10 * s,
				duration: 2.3 * s,
				trimStart: Number.POSITIVE_INFINITY,
			},
			{
				startTime: 10 * s,
				duration: 2.3 * s,
				trimStart: 0,
				retime: { rate: 0 },
			},
		];

		for (const element of cases) {
			expect(() => planTranscriptCut({ ...clip(), element })).toThrow(
				RangeError,
			);
		}
		expect(() =>
			planTranscriptCut({ ...clip(), fps: { numerator: 0, denominator: 1 } }),
		).toThrow(RangeError);
	});

	test("never mutates the words or the deleted set", () => {
		const words = transcript();
		const snapshot = words.map((entry) => ({ ...entry }));
		const deleted = new Set([1, 2]);

		planTranscriptCut({ ...clip(), words, deleted });

		expect(words).toEqual(snapshot);
		expect([...deleted]).toEqual([1, 2]);
	});
});
