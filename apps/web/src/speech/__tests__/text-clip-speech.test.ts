import { describe, expect, test } from "bun:test";
import {
	planTextSpeech,
	speechTextFromClip,
	syncDurationTicks,
} from "@/speech/text-clip-speech";

describe("speechTextFromClip", () => {
	test("turns a line break into a full stop when the line has none", () => {
		expect(speechTextFromClip({ content: "Hello\nworld" })).toBe(
			"Hello. world",
		);
	});

	test("keeps punctuation a line already ends with", () => {
		expect(speechTextFromClip({ content: "Hi!\nthere" })).toBe("Hi! there");
	});

	test("an empty clip has nothing to say", () => {
		expect(speechTextFromClip({ content: "" })).toBe("");
		expect(speechTextFromClip({ content: "  \n\n " })).toBe("");
	});

	test("trims each line and drops blank lines", () => {
		expect(speechTextFromClip({ content: "  One.  \n\n  Two  " })).toBe(
			"One. Two",
		);
	});
});

describe("syncDurationTicks", () => {
	test("converts seconds to ticks", () => {
		expect(
			syncDurationTicks({ audioSeconds: 1.5, ticksPerSecond: 120_000 }),
		).toBe(180_000);
	});

	test("audio shorter than half a tick still lasts a tick", () => {
		expect(
			syncDurationTicks({ audioSeconds: 0, ticksPerSecond: 120_000 }),
		).toBe(1);
	});
});

describe("planTextSpeech", () => {
	test("without syncing the clip keeps its duration and the voice starts with it", () => {
		const plan = planTextSpeech({
			textStart: 48_000,
			textDuration: 96_000,
			audioSeconds: 3,
			sync: false,
			ticksPerSecond: 120_000,
		});
		expect(plan).toEqual({ audioStart: 48_000, newTextDuration: 96_000 });
	});

	test("with syncing the clip stretches to the audio", () => {
		const plan = planTextSpeech({
			textStart: 24_000,
			textDuration: 96_000,
			audioSeconds: 2.5,
			sync: true,
			ticksPerSecond: 120_000,
		});
		expect(plan).toEqual({ audioStart: 24_000, newTextDuration: 300_000 });
	});
});
