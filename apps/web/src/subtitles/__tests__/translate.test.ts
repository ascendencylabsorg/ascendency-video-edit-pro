import { describe, expect, test } from "bun:test";
import {
	TARGET_LANGUAGES,
	WRONG_LINE_COUNT_ERROR,
	translateCaptions,
} from "../translate";
import type { SubtitleCue } from "../types";

const caption = ({
	text,
	startTime,
	duration,
}: {
	text: string;
	startTime: number;
	duration: number;
}): SubtitleCue => ({ text, startTime, duration });

const upperCase = (texts: string[]): Promise<string[]> =>
	Promise.resolve(texts.map((text) => text.toUpperCase()));

describe("translateCaptions", () => {
	test("translates every caption and keeps its timing", async () => {
		const captions = [
			caption({ text: "hello", startTime: 0, duration: 2 }),
			caption({ text: "world", startTime: 2, duration: 1.5 }),
			caption({ text: "again", startTime: 3.5, duration: 2.5 }),
		];

		const result = await translateCaptions({
			captions,
			translate: upperCase,
		});

		expect(result).toHaveLength(3);
		expect(result.map((item) => item.text)).toEqual([
			"HELLO",
			"WORLD",
			"AGAIN",
		]);
		expect(result.map((item) => item.startTime)).toEqual([0, 2, 3.5]);
		expect(result.map((item) => item.duration)).toEqual([2, 1.5, 2.5]);
	});

	test("batches lines in 16s", async () => {
		const captions = Array.from({ length: 40 }, (_, index) =>
			caption({ text: `line ${index}`, startTime: index, duration: 1 }),
		);
		const batches: number[] = [];

		const result = await translateCaptions({
			captions,
			batchSize: 16,
			translate: (texts) => {
				batches.push(texts.length);
				return upperCase(texts);
			},
		});

		expect(batches).toEqual([16, 16, 8]);
		expect(result).toHaveLength(40);
		expect(result.at(-1)?.text).toBe("LINE 39");
	});

	test("does not send empty lines and leaves them as they are", async () => {
		const captions = [
			caption({ text: "hello", startTime: 0, duration: 1 }),
			caption({ text: "  ", startTime: 1, duration: 1 }),
			caption({ text: "world", startTime: 2, duration: 1 }),
		];
		const sent: string[][] = [];

		const result = await translateCaptions({
			captions,
			translate: (texts) => {
				sent.push(texts);
				return upperCase(texts);
			},
		});

		expect(sent).toEqual([["hello", "world"]]);
		expect(result[1]).toEqual(captions[1]);
		expect(result.map((item) => item.text)).toEqual(["HELLO", "  ", "WORLD"]);
	});

	test("throws when the translator drops a line", async () => {
		const captions = [
			caption({ text: "hello", startTime: 0, duration: 1 }),
			caption({ text: "world", startTime: 1, duration: 1 }),
		];

		await expect(
			translateCaptions({
				captions,
				translate: (texts) => Promise.resolve(texts.slice(0, 1)),
			}),
		).rejects.toThrow(WRONG_LINE_COUNT_ERROR);
	});
});

describe("TARGET_LANGUAGES", () => {
	test("lists the seven OPUS-MT targets", () => {
		expect(TARGET_LANGUAGES).toHaveLength(7);
		for (const language of TARGET_LANGUAGES) {
			expect(language.model.startsWith("Xenova/opus-mt-en-")).toBe(true);
		}
	});
});
