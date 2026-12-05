import { describe, expect, test } from "bun:test";
import { transcriptCaptionCues } from "../captions";

const s = 120_000;

/** A 5 s clip at timeline 2 s that shows source 1 s..6 s (trimmed 1 s in). */
const element = { startTime: 2 * s, duration: 5 * s, trimStart: 1 * s };

const spoken = [
	{ text: " Hello", start: 1.0, end: 1.4 },
	{ text: " there.", start: 1.4, end: 1.9 },
	{ text: " Next", start: 3.0, end: 3.5 },
];

describe("transcriptCaptionCues", () => {
	test("maps transcript lines onto timeline seconds", () => {
		expect(transcriptCaptionCues({ words: spoken, element })).toEqual([
			{ text: "Hello there.", startTime: 2, duration: 0.9 },
			{ text: "Next", startTime: 4, duration: 0.5 },
		]);
	});

	test("skips a line that starts before the clip", () => {
		// Source 0.5 s is trimmed away: it maps before the clip's start.
		expect(
			transcriptCaptionCues({
				words: [{ text: " Early", start: 0.5, end: 0.9 }],
				element,
			}),
		).toEqual([]);
	});

	test("clips a line running past the clip end", () => {
		// Source 6.5 s is past the clip's end; the cue stops at 7 s.
		expect(
			transcriptCaptionCues({
				words: [{ text: " Long", start: 5.5, end: 6.5 }],
				element,
			}),
		).toEqual([{ text: "Long", startTime: 6.5, duration: 0.5 }]);
	});

	test("halves the source offsets at 2x", () => {
		expect(
			transcriptCaptionCues({
				words: spoken,
				element: { ...element, retime: { rate: 2 } },
			}),
		).toEqual([
			{ text: "Hello there.", startTime: 2, duration: 0.45 },
			{ text: "Next", startTime: 3, duration: 0.25 },
		]);
	});

	test("skips deleted words", () => {
		expect(
			transcriptCaptionCues({ words: spoken, deleted: new Set([2]), element }),
		).toEqual([{ text: "Hello there.", startTime: 2, duration: 0.9 }]);
	});

	test("returns nothing for an empty transcript", () => {
		expect(transcriptCaptionCues({ words: [], element })).toEqual([]);
	});
});
