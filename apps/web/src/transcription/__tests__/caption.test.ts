import { describe, expect, test } from "bun:test";
import { buildCaptionChunks } from "../caption";
import type { TranscriptionSegment } from "../types";

const end = (c: { startTime: number; duration: number }) => c.startTime + c.duration;
const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");

/**
 * Regression for the 2 Dec 2026 live finding: on a 77.6 s talking head, the last caption started 93.2 s in, so the
 * timeline (and the export) ran 94 s with a 16 s black tail. Fast speech gave every 3-word chunk the 0.8 s minimum and
 * each chunk waited for the previous one to end, so the delay compounded through the clip.
 */
describe("buildCaptionChunks keeps captions on the speech they show", () => {
	// 26 segments of 3 s with 12 words each (4 words/s, faster than 3 words per 0.8 s), back to back: 78 s of speech.
	const fastSpeech: TranscriptionSegment[] = Array.from({ length: 26 }, (_, i) => ({
		text: words(12),
		start: i * 3,
		end: i * 3 + 3,
	}));

	// The editor always passes the end of the transcribed audio (maxEnd), as here.
	test("fast speech does not drift: the last caption ends when the speech ends", () => {
		const captions = buildCaptionChunks({ segments: fastSpeech, maxEnd: 78 });
		expect(Math.max(...captions.map(end))).toBeCloseTo(78, 6);
	});

	test("every caption starts inside its own segment, in order, without overlaps", () => {
		const captions = buildCaptionChunks({ segments: fastSpeech, maxEnd: 78 });
		expect(captions).toHaveLength(26 * 4);
		captions.forEach((caption, index) => {
			const segment = fastSpeech[Math.floor(index / 4)];
			expect(caption.startTime).toBeGreaterThanOrEqual(segment.start - 1e-9);
			expect(end(caption)).toBeLessThanOrEqual(segment.end + 1e-9);
			if (index > 0) expect(caption.startTime).toBeGreaterThanOrEqual(end(captions[index - 1]) - 1e-9);
		});
	});

	test("a chunk's time is its share of the segment's words", () => {
		const [a, b] = buildCaptionChunks({ segments: [{ text: "one two three four", start: 10, end: 12 }], maxEnd: 12 });
		expect(a).toEqual({ text: "one two three", startTime: 10, duration: 1.5 });
		expect(b.startTime).toBeCloseTo(11.5, 9);
		expect(b.duration).toBeCloseTo(0.5, 9);
	});

	test("a short caption is held for the minimum only into the silence after it", () => {
		const captions = buildCaptionChunks({
			segments: [
				{ text: "today.", start: 8.55, end: 8.9 },
				{ text: "Because most people", start: 9.96, end: 11 },
			],
		});
		expect(captions[0].startTime).toBeCloseTo(8.55, 9);
		expect(captions[0].duration).toBeCloseTo(0.8, 9);
		expect(captions[1].startTime).toBeCloseTo(9.96, 9);
	});

	test("the minimum never pushes into the next caption", () => {
		const captions = buildCaptionChunks({
			segments: [
				{ text: "yes", start: 1, end: 1.2 },
				{ text: "and no", start: 1.5, end: 2 },
			],
		});
		expect(end(captions[0])).toBeCloseTo(1.5, 9);
		expect(captions[1].startTime).toBeCloseTo(1.5, 9);
	});

	test("nothing runs past the end of the audio, even when the model reports times beyond it", () => {
		const captions = buildCaptionChunks({
			segments: [
				{ text: "last words here", start: 76.9, end: 79.4 },
				{ text: "ghost", start: 80, end: 80 },
			],
			maxEnd: 77.57,
		});
		expect(captions.map((c) => c.text)).toEqual(["last words here"]);
		expect(end(captions[0])).toBeCloseTo(77.57, 9);
	});

	test("a final segment with no end time gets the minimum, capped at the end of the audio", () => {
		const [caption] = buildCaptionChunks({ segments: [{ text: "bye", start: 77.2, end: 77.2 }], maxEnd: 77.57 });
		expect(caption.startTime).toBeCloseTo(77.2, 9);
		expect(end(caption)).toBeCloseTo(77.57, 9);
	});

	test("segments out of order are placed by time; blank segments are skipped", () => {
		const captions = buildCaptionChunks({
			segments: [
				{ text: "second", start: 5, end: 6 },
				{ text: "  ", start: 2, end: 3 },
				{ text: "first", start: 1, end: 2 },
			],
		});
		expect(captions.map((c) => c.text)).toEqual(["first", "second"]);
	});
});
