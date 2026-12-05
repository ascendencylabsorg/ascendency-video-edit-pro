import { describe, expect, test } from "bun:test";
import {
	pitchRatio,
	shouldChangeVoice,
	VOICE_PRESETS,
	voiceChangedCopy,
	voiceOf,
} from "../voice";

/** Only the fields voiceChangedCopy's "none" path can touch: none of them. */
const createFakeBuffer = (): AudioBuffer =>
	// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the "none" path returns the buffer untouched, so no method is called.
	({
		length: 480,
		sampleRate: 48_000,
		numberOfChannels: 2,
	}) as unknown as AudioBuffer;

describe("pitchRatio", () => {
	test("maps the preset semitones to a pitch multiplier", () => {
		expect(pitchRatio({ semitones: VOICE_PRESETS.deep })).toBeCloseTo(
			0.7492,
			4,
		);
		expect(pitchRatio({ semitones: VOICE_PRESETS.low })).toBeCloseTo(0.8909, 4);
		expect(pitchRatio({ semitones: VOICE_PRESETS.high })).toBeCloseTo(
			1.1892,
			4,
		);
		expect(pitchRatio({ semitones: VOICE_PRESETS.chipmunk })).toBeCloseTo(
			1.4983,
			4,
		);
		expect(pitchRatio({ semitones: 0 })).toBe(1);
		expect(pitchRatio({ semitones: 12 })).toBe(2);
	});
});

describe("voiceOf", () => {
	test("reads a known preset from the params", () => {
		expect(voiceOf({ params: { voice: "deep" } })).toBe("deep");
	});

	test("falls back to none for unknown or missing values", () => {
		expect(voiceOf({ params: { voice: "robot" } })).toBe("none");
		expect(voiceOf({ params: {} })).toBe("none");
	});
});

describe("shouldChangeVoice", () => {
	test("is false when the clip keeps its own voice", () => {
		expect(shouldChangeVoice({ params: { voice: "none" } })).toBe(false);
		expect(shouldChangeVoice({ params: {} })).toBe(false);
		expect(shouldChangeVoice({ params: { voice: "robot" } })).toBe(false);
	});

	test("is true for a real preset", () => {
		expect(shouldChangeVoice({ params: { voice: "chipmunk" } })).toBe(true);
	});
});

describe("voiceChangedCopy", () => {
	test("returns the very same buffer for the none preset", async () => {
		const buffer = createFakeBuffer();
		const copy = await voiceChangedCopy({
			// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the "none" path never touches the context.
			context: {} as unknown as BaseAudioContext,
			buffer,
			voice: "none",
		});

		expect(copy).toBe(buffer);
	});
});
