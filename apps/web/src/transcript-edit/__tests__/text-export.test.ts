import { describe, expect, test } from "bun:test";
import { safeFileBase } from "@/interchange/timeline-file";
import {
	transcriptFileName,
	transcriptSrtFileName,
	transcriptToCaptionLines,
	transcriptToText,
	transcriptVttFileName,
} from "..";

const spoken = [
	{ text: " Hello", start: 0, end: 0.4 },
	{ text: " there.", start: 0.5, end: 0.9 },
	{ text: " Next", start: 2.0, end: 2.3 },
	{ text: " part", start: 2.4, end: 2.7 },
	{ text: " here.", start: 2.8, end: 3.1 },
	{ text: " Um", start: 3.2, end: 3.4 },
	{ text: " done", start: 3.5, end: 3.8 },
];

describe("transcriptToText", () => {
	test("joins kept words into paragraphs split by silence or a sentence end", () => {
		expect(transcriptToText({ words: spoken, withTimes: false })).toBe(
			"Hello there.\n\nNext part here. Um done",
		);
	});

	test("skips deleted words", () => {
		expect(
			transcriptToText({
				words: spoken,
				deleted: new Set([5]),
				withTimes: false,
			}),
		).toBe("Hello there.\n\nNext part here. done");
	});

	test("prefixes each paragraph with its start time", () => {
		expect(transcriptToText({ words: spoken, withTimes: true })).toBe(
			"[00:00] Hello there.\n[00:02] Next part here. Um done",
		);
	});

	test("uses hour timecodes past an hour", () => {
		expect(
			transcriptToText({
				words: [{ text: " Later", start: 3725, end: 3725.5 }],
				withTimes: true,
			}),
		).toBe("[1:02:05] Later");
	});

	test("starts a paragraph on a long gap even without punctuation", () => {
		const words = [
			{ text: " One", start: 0, end: 0.5 },
			{ text: " two", start: 2.5, end: 3.0 },
		];

		expect(transcriptToText({ words, withTimes: false })).toBe("One\n\ntwo");
	});

	test("returns nothing when every word is deleted", () => {
		expect(
			transcriptToText({
				words: spoken,
				deleted: new Set(spoken.map((_, index) => index)),
				withTimes: false,
			}),
		).toBe("");
		expect(transcriptToText({ words: [], withTimes: true })).toBe("");
	});
});

describe("transcriptFileName", () => {
	test("replaces the clip extension with a transcript suffix", () => {
		expect(transcriptFileName({ clipName: "talk.mp4" })).toBe(
			"talk transcript.txt",
		);
	});

	test("falls back to the timeline base for an unnamed clip", () => {
		expect(transcriptFileName({ clipName: "" })).toBe(
			"timeline transcript.txt",
		);
	});

	test("sanitizes the clip base before adding the suffix", () => {
		expect(transcriptFileName({ clipName: "a/b:c.wav" })).toBe(
			`${safeFileBase("a/b:c")} transcript.txt`,
		);
	});
});

describe("transcriptSrtFileName", () => {
	test("uses the transcript base with an srt suffix", () => {
		expect(transcriptSrtFileName({ clipName: "talk.mp4" })).toBe(
			"talk transcript.srt",
		);
	});
});

describe("transcriptVttFileName", () => {
	test("uses the transcript base with a vtt suffix", () => {
		expect(transcriptVttFileName({ clipName: "talk.mp4" })).toBe(
			"talk transcript.vtt",
		);
	});

	test("keeps the text and srt names unchanged", () => {
		expect(transcriptFileName({ clipName: "talk.mp4" })).toBe(
			"talk transcript.txt",
		);
		expect(transcriptSrtFileName({ clipName: "talk.mp4" })).toBe(
			"talk transcript.srt",
		);
	});
});

/** `count` short words, 0.3 s each, back to back with no gaps. */
function shortWords({ count }: { count: number }) {
	return Array.from({ length: count }, (_, index) => ({
		text: "a",
		start: index * 0.3,
		end: (index + 1) * 0.3,
	}));
}

describe("transcriptToCaptionLines", () => {
	test("splits after seven words", () => {
		const lines = transcriptToCaptionLines({ words: shortWords({ count: 9 }) });

		expect(lines.map((line) => line.text)).toEqual(["a a a a a a a", "a a"]);
		expect(lines[0]?.start).toBeCloseTo(0);
		expect(lines[0]?.end).toBeCloseTo(2.1);
		expect(lines[1]?.start).toBeCloseTo(2.1);
		expect(lines[1]?.end).toBeCloseTo(2.7);
	});

	test("splits on a long gap between kept words", () => {
		const lines = transcriptToCaptionLines({
			words: [
				{ text: "Hi", start: 0, end: 0.3 },
				{ text: "there", start: 0.4, end: 0.7 },
				{ text: "after", start: 1.3, end: 1.6 },
			],
		});

		expect(lines.map((line) => line.text)).toEqual(["Hi there", "after"]);
		expect(lines[1]?.start).toBeCloseTo(1.3);
	});

	test("splits after a word that ends a sentence", () => {
		const lines = transcriptToCaptionLines({
			words: [
				{ text: "Done.", start: 0, end: 0.3 },
				{ text: "Next", start: 0.35, end: 0.6 },
			],
		});

		expect(lines.map((line) => line.text)).toEqual(["Done.", "Next"]);
	});

	test("skips a deleted word without splitting the line", () => {
		const lines = transcriptToCaptionLines({
			words: [
				{ text: "one", start: 0, end: 0.3 },
				{ text: "two", start: 0.35, end: 0.6 },
				{ text: "three", start: 0.65, end: 0.9 },
			],
			deleted: new Set([1]),
		});

		expect(lines).toHaveLength(1);
		expect(lines[0]?.text).toBe("one three");
		expect(lines[0]?.start).toBeCloseTo(0);
		expect(lines[0]?.end).toBeCloseTo(0.9);
	});

	test("caps each line at the character budget", () => {
		const words = Array.from({ length: 7 }, (_, index) => ({
			text: "abcdefghij",
			start: index * 0.3,
			end: (index + 1) * 0.3,
		}));

		const lines = transcriptToCaptionLines({ words });

		expect(lines.map((line) => line.text.split(" ").length)).toEqual([3, 3, 1]);
	});

	test("returns nothing for empty input", () => {
		expect(transcriptToCaptionLines({ words: [] })).toEqual([]);
	});
});
