import { describe, expect, test } from "bun:test";
import { parseVtt } from "../vtt";
import { writeVtt } from "../write";

describe("parseVtt", () => {
	test("round-trips writeVtt output", () => {
		const input = writeVtt({
			lines: [
				{ start: 0.5, end: 2, text: "Hello there" },
				{ start: 2.5, end: 4.25, text: "Second line & <more>" },
			],
		});

		const result = parseVtt({ input });

		expect(result.warnings).toEqual([]);
		expect(result.skippedCueCount).toBe(0);
		expect(result.captions).toEqual([
			{ text: "Hello there", startTime: 0.5, duration: 1.5 },
			{ text: "Second line & <more>", startTime: 2.5, duration: 1.75 },
		]);
	});

	test("accepts timestamps without hours", () => {
		const input = "WEBVTT\n\n00:01.000 --> 00:02.500\nShort form\n";

		const result = parseVtt({ input });

		expect(result.captions).toEqual([
			{ text: "Short form", startTime: 1, duration: 1.5 },
		]);
	});

	test("handles identifiers and cue settings, ignoring NOTE and STYLE blocks", () => {
		const input = [
			"WEBVTT",
			"",
			"NOTE this is a comment",
			"",
			"STYLE",
			"::cue { color: yellow }",
			"",
			"intro",
			"00:00:01.000 --> 00:00:02.000 align:start position:10%",
			"With settings",
		].join("\n");

		const result = parseVtt({ input });

		expect(result.captions).toEqual([
			{ text: "With settings", startTime: 1, duration: 1 },
		]);
		expect(result.skippedCueCount).toBe(0);
		expect(result.warnings).toEqual([]);
	});

	test("strips cue tags and inline timestamps", () => {
		const input = [
			"WEBVTT",
			"",
			"00:00:01.000 --> 00:00:02.000",
			"<v Roger>Hi <b>there</b></v>",
			"<00:00:01.500>word",
		].join("\n");

		const result = parseVtt({ input });

		expect(result.captions).toEqual([
			{ text: "Hi there\nword", startTime: 1, duration: 1 },
		]);
	});

	test("warns when the WEBVTT header is missing", () => {
		const result = parseVtt({
			input: "1\n00:00:01,000 --> 00:00:02,000\nNot vtt\n",
		});

		expect(result.captions).toEqual([]);
		expect(result.warnings).toEqual(["This is not a WebVTT file."]);
	});

	test("counts a cue whose end is not after its start as skipped", () => {
		const input = [
			"WEBVTT",
			"",
			"00:00:02.000 --> 00:00:01.000",
			"Backwards",
		].join("\n");

		const result = parseVtt({ input });

		expect(result.captions).toEqual([]);
		expect(result.skippedCueCount).toBe(1);
	});

	test("empty input has no captions and no warnings", () => {
		const result = parseVtt({ input: "   \n" });

		expect(result).toEqual({
			captions: [],
			skippedCueCount: 0,
			warnings: [],
		});
	});
});
