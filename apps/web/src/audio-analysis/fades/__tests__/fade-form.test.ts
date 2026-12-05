import { describe, expect, it } from "bun:test";
import { FADE_SHAPES } from "../curves";
import {
	FADE_LENGTHS,
	FADE_SHAPE_LABELS,
	clampFadeInput,
	fadeLengthSeconds,
	parseFadeInput,
} from "../fade-form";

describe("clampFadeInput", () => {
	it("keeps a fade inside the room the other fade leaves", () => {
		expect(clampFadeInput({ value: 9, other: 2, durationSeconds: 10 })).toBe(8);
	});

	it("clamps a negative fade to zero", () => {
		expect(clampFadeInput({ value: -1, other: 2, durationSeconds: 10 })).toBe(
			0,
		);
	});

	it("treats NaN as zero", () => {
		expect(
			clampFadeInput({ value: Number.NaN, other: 2, durationSeconds: 10 }),
		).toBe(0);
	});

	it("never drops below zero when the other fade fills the clip", () => {
		expect(clampFadeInput({ value: 1, other: 10, durationSeconds: 10 })).toBe(
			0,
		);
	});

	it("rounds to two decimal places", () => {
		expect(
			clampFadeInput({ value: 2.3456, other: 0, durationSeconds: 10 }),
		).toBe(2.35);
		expect(
			clampFadeInput({ value: 0.5349, other: 0, durationSeconds: 10 }),
		).toBe(0.53);
	});

	it("stays at or below a max that rounding would overshoot", () => {
		expect(
			clampFadeInput({ value: 7.999, other: 2, durationSeconds: 10 }),
		).toBe(8);
	});
});

describe("parseFadeInput", () => {
	it("reads a plain decimal", () => {
		expect(parseFadeInput({ text: "0.5" })).toBe(0.5);
	});

	it("reads a comma decimal", () => {
		expect(parseFadeInput({ text: "0,5" })).toBe(0.5);
	});

	it("reads a value with a seconds suffix", () => {
		expect(parseFadeInput({ text: "1.25s" })).toBe(1.25);
	});

	it("ignores surrounding whitespace", () => {
		expect(parseFadeInput({ text: " 2 " })).toBe(2);
	});

	it("rejects an empty string", () => {
		expect(parseFadeInput({ text: "" })).toBeNull();
	});

	it("rejects a non-number", () => {
		expect(parseFadeInput({ text: "abc" })).toBeNull();
	});

	it("rejects a negative value", () => {
		expect(parseFadeInput({ text: "-1" })).toBeNull();
	});
});

describe("FADE_SHAPE_LABELS", () => {
	it("labels every fade shape exactly once", () => {
		for (const shape of FADE_SHAPES) {
			expect(FADE_SHAPE_LABELS[shape]).toBeTruthy();
		}
		expect(Object.keys(FADE_SHAPE_LABELS)).toHaveLength(FADE_SHAPES.length);
	});
});

describe("fadeLengthSeconds", () => {
	it("keeps a short preset on a long clip", () => {
		expect(fadeLengthSeconds({ seconds: 0.2, durationSeconds: 10 })).toBe(0.2);
	});

	it("keeps a long preset on a long clip", () => {
		expect(fadeLengthSeconds({ seconds: 2, durationSeconds: 10 })).toBe(2);
	});

	it("caps a long preset at half a short clip", () => {
		expect(fadeLengthSeconds({ seconds: 2, durationSeconds: 3 })).toBe(1.5);
	});

	it("rounds the half-clip cap down to two decimals", () => {
		expect(fadeLengthSeconds({ seconds: 2, durationSeconds: 1.005 })).toBe(0.5);
	});

	it("never drops below zero on an empty clip", () => {
		expect(fadeLengthSeconds({ seconds: 0.5, durationSeconds: 0 })).toBe(0);
	});
});

describe("FADE_LENGTHS", () => {
	it("lists the three presets in order", () => {
		expect(FADE_LENGTHS.map((option) => option.id)).toEqual([
			"short",
			"medium",
			"long",
		]);
	});
});
