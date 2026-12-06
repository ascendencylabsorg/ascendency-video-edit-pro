import { describe, expect, test } from "bun:test";
import { isUpright, shortCanvasSize } from "..";

describe("shortCanvasSize", () => {
	test("turns a 1920 x 1080 long video into a 1080 x 1920 short", () => {
		expect(shortCanvasSize({ canvas: { width: 1920, height: 1080 } })).toEqual({
			width: 1080,
			height: 1920,
		});
	});

	test("leaves a canvas that is already 1080 x 1920 alone", () => {
		expect(shortCanvasSize({ canvas: { width: 1080, height: 1920 } })).toEqual({
			width: 1080,
			height: 1920,
		});
	});

	test("makes a square canvas upright from its shorter side", () => {
		expect(shortCanvasSize({ canvas: { width: 1080, height: 1080 } })).toEqual({
			width: 1080,
			height: 1920,
		});
	});

	test("turns 4K 3840 x 2160 into 2160 x 3840", () => {
		expect(shortCanvasSize({ canvas: { width: 3840, height: 2160 } })).toEqual({
			width: 2160,
			height: 3840,
		});
	});

	test("turns 720p 1280 x 720 into 720 x 1280", () => {
		expect(shortCanvasSize({ canvas: { width: 1280, height: 720 } })).toEqual({
			width: 720,
			height: 1280,
		});
	});
});

describe("isUpright", () => {
	test("is true for 1080 x 1920", () => {
		expect(isUpright({ canvas: { width: 1080, height: 1920 } })).toBe(true);
	});

	test("is false for 1920 x 1080 and 1080 x 1080", () => {
		expect(isUpright({ canvas: { width: 1920, height: 1080 } })).toBe(false);
		expect(isUpright({ canvas: { width: 1080, height: 1080 } })).toBe(false);
	});
});
