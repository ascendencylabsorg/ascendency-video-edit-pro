import { describe, expect, test } from "bun:test";
import {
	HISTOGRAM_BINS,
	frameHistogram,
	histogramDistance,
} from "@/media-index";

const SIZE = 8;

function solidFrame({
	red,
	green,
	blue,
}: {
	red: number;
	green: number;
	blue: number;
}): Uint8ClampedArray {
	const frame = new Uint8ClampedArray(SIZE * SIZE * 4);
	for (let pixel = 0; pixel < SIZE * SIZE; pixel++) {
		frame[pixel * 4] = red;
		frame[pixel * 4 + 1] = green;
		frame[pixel * 4 + 2] = blue;
		frame[pixel * 4 + 3] = 255;
	}
	return frame;
}

function histogramOf({
	rgb,
}: {
	rgb: { red: number; green: number; blue: number };
}): Float32Array {
	return frameHistogram({
		rgba: solidFrame(rgb),
		width: SIZE,
		height: SIZE,
	});
}

describe("frameHistogram", () => {
	test("returns three normalised channel histograms", () => {
		const histogram = histogramOf({
			rgb: { red: 255, green: 0, blue: 128 },
		});

		expect(histogram.length).toBe(3 * HISTOGRAM_BINS);

		for (let channel = 0; channel < 3; channel++) {
			let sum = 0;
			for (let bin = 0; bin < HISTOGRAM_BINS; bin++) {
				sum += histogram[channel * HISTOGRAM_BINS + bin];
			}
			expect(sum).toBeCloseTo(1, 6);
		}

		// Red 255 -> bin 15, green 0 -> bin 0, blue 128 -> bin 8.
		expect(histogram[0 * HISTOGRAM_BINS + 15]).toBe(1);
		expect(histogram[1 * HISTOGRAM_BINS + 0]).toBe(1);
		expect(histogram[2 * HISTOGRAM_BINS + 8]).toBe(1);
	});

	test("buckets channel values with value >> 4", () => {
		const histogram = frameHistogram({
			rgba: solidFrame({ red: 16, green: 31, blue: 32 }),
			width: SIZE,
			height: SIZE,
		});

		expect(histogram[0 * HISTOGRAM_BINS + 1]).toBe(1);
		expect(histogram[1 * HISTOGRAM_BINS + 1]).toBe(1);
		expect(histogram[2 * HISTOGRAM_BINS + 2]).toBe(1);
	});

	test("throws RangeError when rgba does not match the dimensions", () => {
		expect(() =>
			frameHistogram({
				rgba: new Uint8ClampedArray(10),
				width: SIZE,
				height: SIZE,
			}),
		).toThrow(RangeError);
	});

	test("throws RangeError for non-positive or fractional dimensions", () => {
		const rgba = solidFrame({ red: 0, green: 0, blue: 0 });

		expect(() => frameHistogram({ rgba, width: 0, height: SIZE })).toThrow(
			RangeError,
		);
		expect(() => frameHistogram({ rgba, width: SIZE, height: -1 })).toThrow(
			RangeError,
		);
		expect(() => frameHistogram({ rgba, width: 2.5, height: SIZE })).toThrow(
			RangeError,
		);
	});
});

describe("histogramDistance", () => {
	const red = histogramOf({ rgb: { red: 255, green: 0, blue: 0 } });
	const blue = histogramOf({ rgb: { red: 0, green: 0, blue: 255 } });
	const black = histogramOf({ rgb: { red: 0, green: 0, blue: 0 } });
	const white = histogramOf({ rgb: { red: 255, green: 255, blue: 255 } });

	test("is 0 for identical frames", () => {
		expect(histogramDistance({ a: red, b: red })).toBe(0);
	});

	test("is 2/3 for red vs blue (red and blue channels move)", () => {
		expect(histogramDistance({ a: red, b: blue })).toBe(2 / 3);
	});

	test("is 1 for black vs white", () => {
		expect(histogramDistance({ a: black, b: white })).toBe(1);
	});

	test("is symmetric", () => {
		expect(histogramDistance({ a: blue, b: red })).toBe(2 / 3);
	});

	test("throws RangeError when histogram lengths differ", () => {
		expect(() => histogramDistance({ a: red, b: new Float32Array(3) })).toThrow(
			RangeError,
		);
	});
});
