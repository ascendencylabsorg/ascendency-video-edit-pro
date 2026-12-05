import { describe, expect, test } from "bun:test";
import type { SceneTracks, TextElement, TextTrack } from "@/timeline/types";
import { parseSrt } from "../srt";
import {
	captionLinesFromTracks,
	captionsTextFileName,
	formatSrtTime,
	formatVttTime,
	writePlainText,
	writeSrt,
	writeVtt,
	type CaptionLine,
} from "../write";
import { sampleTracks, title } from "@/editing/__tests__/fixtures";

const captionElement = ({
	id,
	index,
	start,
	duration,
	content,
	hidden,
}: {
	id: string;
	index: number;
	start: number;
	duration: number;
	content: string;
	hidden?: boolean;
}): TextElement => ({
	...title({ id, start, duration, content }),
	name: `Caption ${index}`,
	params: { content },
	hidden,
});

const captionTrack = ({
	elements,
}: {
	elements: TextElement[];
}): TextTrack => ({
	id: "captions",
	name: "Text",
	type: "text",
	hidden: false,
	elements,
});

const tracksWith = ({ overlay }: { overlay: SceneTracks["overlay"] }) => ({
	...sampleTracks(),
	overlay,
});

describe("formatSrtTime", () => {
	test("zero is 00:00:00,000", () => {
		expect(formatSrtTime({ seconds: 0 })).toBe("00:00:00,000");
	});

	test("keeps hours and milliseconds", () => {
		expect(formatSrtTime({ seconds: 3661.5 })).toBe("01:01:01,500");
	});

	test("rounds to the nearest millisecond", () => {
		expect(formatSrtTime({ seconds: 59.9996 })).toBe("00:01:00,000");
	});

	test("negative clamps to zero", () => {
		expect(formatSrtTime({ seconds: -2 })).toBe("00:00:00,000");
	});
});

describe("formatVttTime", () => {
	test("uses a dot before milliseconds", () => {
		expect(formatVttTime({ seconds: 1.25 })).toBe("00:00:01.250");
	});
});

describe("writeSrt", () => {
	test("numbers blocks and keeps line breaks", () => {
		const lines: CaptionLine[] = [
			{ start: 0, end: 1.5, text: "Hello" },
			{ start: 2, end: 3.25, text: "Two\nlines" },
		];

		expect(writeSrt({ lines })).toBe(
			"1\n00:00:00,000 --> 00:00:01,500\nHello\n\n2\n00:00:02,000 --> 00:00:03,250\nTwo\nlines\n",
		);
	});

	test("no lines is an empty file", () => {
		expect(writeSrt({ lines: [] })).toBe("");
	});

	test("a zero-length cue becomes one millisecond long", () => {
		expect(writeSrt({ lines: [{ start: 1, end: 1, text: "Blink" }] })).toBe(
			"1\n00:00:01,000 --> 00:00:01,001\nBlink\n",
		);
	});

	test("output parses back to the same texts and times", () => {
		const lines: CaptionLine[] = [
			{ start: 0, end: 1.5, text: "Hello" },
			{ start: 2, end: 3.25, text: "Two\nlines" },
		];

		const parsed = parseSrt({ input: writeSrt({ lines }) });

		expect(parsed.skippedCueCount).toBe(0);
		expect(parsed.captions.map((caption) => caption.text)).toEqual([
			"Hello",
			"Two\nlines",
		]);
		parsed.captions.forEach((caption, index) => {
			const line = lines[index]!;
			expect(Math.abs(caption.startTime - line.start)).toBeLessThanOrEqual(
				0.001,
			);
			expect(
				Math.abs(caption.startTime + caption.duration - line.end),
			).toBeLessThanOrEqual(0.001);
		});
	});
});

describe("writeVtt", () => {
	test("starts with the WEBVTT header and escapes markup", () => {
		const output = writeVtt({
			lines: [{ start: 0, end: 1, text: "<b>A & B</b>" }],
		});

		expect(output.startsWith("WEBVTT\n\n")).toBe(true);
		expect(output).toContain("&lt;b&gt;A &amp; B&lt;/b&gt;");
	});

	test("no lines is just the header", () => {
		expect(writeVtt({ lines: [] })).toBe("WEBVTT\n");
	});
});

describe("writePlainText", () => {
	test("orders by start and trims each text", () => {
		const lines: CaptionLine[] = [
			{ start: 2, end: 3, text: " world " },
			{ start: 0, end: 1, text: "Hello" },
		];

		expect(writePlainText({ lines })).toBe("Hello\nworld");
	});

	test("skips a blank text", () => {
		const lines: CaptionLine[] = [
			{ start: 0, end: 1, text: "First" },
			{ start: 1, end: 2, text: "  " },
			{ start: 2, end: 3, text: "Last" },
		];

		expect(writePlainText({ lines })).toBe("First\nLast");
	});

	test("no lines is an empty string", () => {
		expect(writePlainText({ lines: [] })).toBe("");
	});

	test("does not mutate the input", () => {
		const lines: CaptionLine[] = [
			{ start: 2, end: 3, text: " second " },
			{ start: 0, end: 1, text: "first" },
		];

		writePlainText({ lines });

		expect(lines).toEqual([
			{ start: 2, end: 3, text: " second " },
			{ start: 0, end: 1, text: "first" },
		]);
	});
});

describe("captionsTextFileName", () => {
	test("appends -captions.txt to the base", () => {
		expect(captionsTextFileName({ base: "Promo" })).toBe("Promo-captions.txt");
	});

	test("an empty base falls back to captions.txt", () => {
		expect(captionsTextFileName({ base: "" })).toBe("captions.txt");
	});
});

describe("captionLinesFromTracks", () => {
	test("skips hidden and empty captions and sorts by start", () => {
		const tracks = tracksWith({
			overlay: [
				captionTrack({
					elements: [
						captionElement({
							id: "c2",
							index: 2,
							start: 4,
							duration: 2,
							content: "Second",
						}),
						captionElement({
							id: "hidden",
							index: 3,
							start: 1,
							duration: 1,
							content: "Hidden",
							hidden: true,
						}),
						captionElement({
							id: "empty",
							index: 4,
							start: 2,
							duration: 1,
							content: "   ",
						}),
						captionElement({
							id: "c1",
							index: 1,
							start: 1,
							duration: 1,
							content: "First",
						}),
					],
				}),
			],
		});

		expect(captionLinesFromTracks({ tracks })).toEqual([
			{ start: 1, end: 2, text: "First" },
			{ start: 4, end: 6, text: "Second" },
		]);
	});

	test("prefers a track mostly named Caption n over a bigger text track", () => {
		const tracks = tracksWith({
			overlay: [
				captionTrack({
					elements: [
						captionElement({
							id: "caption",
							index: 1,
							start: 0,
							duration: 1,
							content: "Caption",
						}),
					],
				}),
				{
					...captionTrack({
						elements: [
							title({ id: "t1", start: 0, duration: 1, content: "One" }),
							title({ id: "t2", start: 1, duration: 1, content: "Two" }),
							title({ id: "t3", start: 2, duration: 1, content: "Three" }),
						],
					}),
					id: "titles",
				},
			],
		});

		expect(captionLinesFromTracks({ tracks })).toEqual([
			{ start: 0, end: 1, text: "Caption" },
		]);
	});

	test("falls back to the text track with the most elements", () => {
		const tracks = tracksWith({
			overlay: [
				captionTrack({
					elements: [
						title({ id: "t1", start: 0, duration: 1, content: "One" }),
					],
				}),
				{
					...captionTrack({
						elements: [
							title({ id: "t2", start: 0, duration: 1, content: "Two" }),
							title({ id: "t3", start: 1, duration: 1, content: "Three" }),
						],
					}),
					id: "bigger",
				},
			],
		});

		expect(captionLinesFromTracks({ tracks }).map((line) => line.text)).toEqual(
			["Two", "Three"],
		);
	});

	test("no text track is no captions", () => {
		const tracks = tracksWith({ overlay: [] });
		expect(captionLinesFromTracks({ tracks })).toEqual([]);
	});
});
