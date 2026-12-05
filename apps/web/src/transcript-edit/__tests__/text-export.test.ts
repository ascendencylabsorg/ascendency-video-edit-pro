import { describe, expect, test } from "bun:test";
import { safeFileBase } from "@/interchange/timeline-file";
import { transcriptFileName, transcriptToText } from "..";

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
