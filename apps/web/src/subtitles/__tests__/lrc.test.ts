import { describe, expect, test } from "bun:test";
import { LRC_LAST_CUE_SECONDS, parseLrc } from "../lrc";
import { parseSubtitleFile } from "../parse";

describe("parseLrc", () => {
	test("parses simple time tagged lines with the last cue using the default duration", () => {
		const result = parseLrc({ input: "[00:01.00]Hello\n[00:03.50]World" });

		expect(result.warnings).toEqual([]);
		expect(result.skippedCueCount).toBe(0);
		expect(result.captions).toEqual([
			{ text: "Hello", startTime: 1, duration: 2.5 },
			{ text: "World", startTime: 3.5, duration: LRC_LAST_CUE_SECONDS },
		]);
	});

	test("ignores metadata tags", () => {
		const result = parseLrc({ input: "[ar:Me]\n[ti:Song]\n[00:00.00]Go" });

		expect(result.captions).toEqual([
			{ text: "Go", startTime: 0, duration: LRC_LAST_CUE_SECONDS },
		]);
		expect(result.skippedCueCount).toBe(0);
	});

	test("emits one cue per repeated time tag and sorts by time", () => {
		const result = parseLrc({
			input: "[00:10.00][00:20.00]Chorus\n[00:15.00]Verse",
		});

		expect(result.captions).toEqual([
			{ text: "Chorus", startTime: 10, duration: 5 },
			{ text: "Verse", startTime: 15, duration: 5 },
			{ text: "Chorus", startTime: 20, duration: LRC_LAST_CUE_SECONDS },
		]);
		expect(result.skippedCueCount).toBe(0);
	});

	test("an empty text line ends the previous cue", () => {
		const result = parseLrc({
			input: "[00:01.00]Hi\n[00:02.00]\n[00:05.00]Bye",
		});

		expect(result.captions).toEqual([
			{ text: "Hi", startTime: 1, duration: 1 },
			{ text: "Bye", startTime: 5, duration: LRC_LAST_CUE_SECONDS },
		]);
		expect(result.skippedCueCount).toBe(0);
	});

	test("strips enhanced word stamps and collapses spaces", () => {
		const result = parseLrc({
			input: "[00:01.00]<00:01.00>Hel<00:01.40>lo there",
		});

		expect(result.captions).toEqual([
			{ text: "Hello there", startTime: 1, duration: LRC_LAST_CUE_SECONDS },
		]);
	});

	test("applies the offset tag", () => {
		expect(parseLrc({ input: "[offset:+500]\n[00:01.00]A" }).captions).toEqual([
			{ text: "A", startTime: 0.5, duration: LRC_LAST_CUE_SECONDS },
		]);
		expect(parseLrc({ input: "[offset:-250]\n[00:01.00]A" }).captions).toEqual([
			{ text: "A", startTime: 1.25, duration: LRC_LAST_CUE_SECONDS },
		]);
		expect(parseLrc({ input: "[offset:+500]\n[00:00.20]A" }).captions).toEqual([
			{ text: "A", startTime: 0, duration: LRC_LAST_CUE_SECONDS },
		]);
	});

	test("reads every fraction form as a decimal fraction", () => {
		expect(parseLrc({ input: "[00:01.5]A" }).captions[0]?.startTime).toBe(1.5);
		expect(parseLrc({ input: "[00:01.05]A" }).captions[0]?.startTime).toBe(
			1.05,
		);
		expect(parseLrc({ input: "[00:01:500]A" }).captions[0]?.startTime).toBe(
			1.5,
		);
		expect(parseLrc({ input: "[1:02]A" }).captions[0]?.startTime).toBe(62);
	});

	test("counts lines that match nothing as skipped", () => {
		const result = parseLrc({ input: "hello\n[00:01.00]A" });

		expect(result.skippedCueCount).toBe(1);
		expect(result.captions).toEqual([
			{ text: "A", startTime: 1, duration: LRC_LAST_CUE_SECONDS },
		]);
	});

	test("normalises CRLF input the same as LF", () => {
		const lf = parseLrc({ input: "[00:01.00]Hello\n[00:03.50]World" });
		const crlf = parseLrc({ input: "[00:01.00]Hello\r\n[00:03.50]World\r\n" });

		expect(crlf).toEqual(lf);
	});

	test("empty input produces no cues", () => {
		expect(parseLrc({ input: "  \n\n" })).toEqual({
			captions: [],
			skippedCueCount: 0,
			warnings: [],
		});
	});
});

describe("parseSubtitleFile", () => {
	test("dispatches .lrc files to the LRC parser, case insensitively", () => {
		const result = parseSubtitleFile({
			fileName: "Song.LRC",
			input: "[00:01.00]Hello\n[00:03.50]World",
		});

		expect(result.captions).toEqual([
			{ text: "Hello", startTime: 1, duration: 2.5 },
			{ text: "World", startTime: 3.5, duration: LRC_LAST_CUE_SECONDS },
		]);
	});
});
