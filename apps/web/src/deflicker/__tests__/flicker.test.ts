import { describe, expect, test } from "bun:test";
import {
	brightnessCorrections,
	brightnessSlider,
	hasFlicker,
	meanLuma,
	smoothLuma,
} from "@/deflicker/flicker";

/** RGBA bytes from whole pixels. */
function rgbaOf({
	pixels,
}: {
	pixels: Array<[number, number, number, number]>;
}): Uint8ClampedArray {
	return new Uint8ClampedArray(pixels.flat());
}

describe("meanLuma", () => {
	test("white is 1 and black is 0", () => {
		const white = meanLuma({
			data: rgbaOf({
				pixels: [
					[255, 255, 255, 255],
					[255, 255, 255, 255],
				],
			}),
			width: 2,
			height: 1,
		});
		const black = meanLuma({
			data: rgbaOf({
				pixels: [
					[0, 0, 0, 255],
					[0, 0, 0, 255],
				],
			}),
			width: 2,
			height: 1,
		});

		expect(white).toBeCloseTo(1, 5);
		expect(black).toBe(0);
	});

	test("pure red is its Rec.709 weight", () => {
		const red = meanLuma({
			data: rgbaOf({ pixels: [[255, 0, 0, 255]] }),
			width: 1,
			height: 1,
		});

		expect(Math.abs(red - 0.2126)).toBeLessThan(0.001);
	});
});

describe("smoothLuma", () => {
	test("averages a centred window, clipping it at the ends", () => {
		const smoothed = smoothLuma({
			values: [0.5, 0.6, 0.5, 0.6, 0.5],
			window: 3,
		});
		const expected = [0.55, 0.5333, 0.5667, 0.5333, 0.55];

		expect(smoothed).toHaveLength(expected.length);
		for (let index = 0; index < expected.length; index += 1) {
			expect(smoothed[index]).toBeCloseTo(expected[index] ?? 0, 3);
		}
	});
});

describe("brightnessCorrections", () => {
	test("a constant series needs no correction and does not flicker", () => {
		const values = [0.5, 0.5, 0.5, 0.5, 0.5];

		expect(brightnessCorrections({ values })).toEqual([0, 0, 0, 0, 0]);
		expect(hasFlicker({ values })).toBe(false);
	});

	test("a dark frame among steady ones is corrected upwards", () => {
		const corrections = brightnessCorrections({
			values: [0.5, 0.5, 0.2, 0.5, 0.5],
		});

		expect(corrections[2]).toBeCloseTo(0.24, 5);
		expect(corrections[0]).toBeCloseTo(-0.1, 5);
	});

	test("alternating brightness is flicker", () => {
		expect(hasFlicker({ values: [0.5, 0.6, 0.5, 0.6, 0.5] })).toBe(true);
	});
});

describe("brightnessSlider", () => {
	test("scales a correction to the -50..50 Brightness slider", () => {
		expect(brightnessSlider({ offset: 0.1 })).toBe(25);
		expect(brightnessSlider({ offset: -0.04 })).toBe(-10);
		expect(brightnessSlider({ offset: 1 })).toBe(50);
		expect(brightnessSlider({ offset: -1 })).toBe(-50);
	});
});
