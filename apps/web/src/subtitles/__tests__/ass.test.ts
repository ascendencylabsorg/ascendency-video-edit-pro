import { describe, expect, test } from "bun:test";
import { parseAss } from "../ass";

describe("parseAss", () => {
	test("maps the style and cues, and skips a cue whose range runs backwards", () => {
		const result = parseAss({
			input: [
				"[Script Info]",
				"PlayResY: 720",
				"",
				"[V4+ Styles]",
				"Format: Name, Fontname, Fontsize, PrimaryColour, Bold",
				"Style: Default,Arial,48,&H00FFFFFF,0",
				"",
				"[Events]",
				"Format: Layer, Start, End, Style, Text",
				"Dialogue: 0,0:00:01.00,0:00:02.50,Default,Hello there",
				"Dialogue: 0,0:00:03.00,0:00:02.00,Default,Backwards",
			].join("\n"),
		});

		expect(result).toEqual({
			captions: [
				{
					duration: 1.5,
					startTime: 1,
					style: {
						color: "#ffffff",
						fontFamily: "Arial",
						fontSizeRatioOfPlayHeight: 0.067,
						fontWeight: "normal",
						textAlign: "center",
					},
					text: "Hello there",
				},
			],
			skippedCueCount: 1,
			warnings: [
				"Ignored unsupported ASS style features such as outline, shadow, rotation, or scaling.",
			],
		});
	});

	test("ignores a style whose name is empty without throwing", () => {
		const result = parseAss({
			input: [
				"[Script Info]",
				"PlayResY: 720",
				"",
				"[V4+ Styles]",
				"Format: Name, Fontname, Fontsize, PrimaryColour, Bold",
				"Style: ,Arial,48,&H00FFFFFF,0",
				"",
				"[Events]",
				"Format: Layer, Start, End, Style, Text",
				"Dialogue: 0,0:00:01.00,0:00:02.00,Default,Hi",
			].join("\n"),
		});

		expect(result).toEqual({
			captions: [{ duration: 1, startTime: 1, text: "Hi" }],
			skippedCueCount: 0,
			warnings: [
				"Fell back to default subtitle styling for 1 cue(s) that referenced missing ASS styles.",
			],
		});
	});
});
