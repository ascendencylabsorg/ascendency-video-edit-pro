import { describe, expect, test } from "bun:test";
import { autoAdjust, frameStats, type FrameStats } from "@/colour/auto-adjust";
import { neutralTemperature } from "@/colour/white-balance";

/** A solid-colour RGBA frame, the simplest thing frameStats can be handed. */
function solidFrame({
	r,
	g,
	b,
	width = 4,
	height = 4,
}: {
	r: number;
	g: number;
	b: number;
	width?: number;
	height?: number;
}): Uint8ClampedArray {
	const data = new Uint8ClampedArray(width * height * 4);
	for (let pixel = 0; pixel < width * height; pixel += 1) {
		const offset = pixel * 4;
		data[offset] = r;
		data[offset + 1] = g;
		data[offset + 2] = b;
		data[offset + 3] = 255;
	}
	return data;
}

/** Stats for the listed percentile range; the mean only matters to the temperature, which is checked apart. */
function statsWith({ low, high }: { low: number; high: number }): FrameStats {
	return { mean: { r: 128, g: 128, b: 128 }, low, high };
}

describe("frameStats", () => {
	test("reads the mean and both percentiles of an all-grey frame", () => {
		const stats = frameStats({
			data: solidFrame({ r: 128, g: 128, b: 128 }),
			width: 4,
			height: 4,
		});

		expect(stats.mean).toEqual({ r: 128, g: 128, b: 128 });
		expect(Math.abs(stats.low - 0.502)).toBeLessThan(0.01);
		expect(Math.abs(stats.high - 0.502)).toBeLessThanOrEqual(0.01);
	});

	test("rejects a buffer that does not match the frame size", () => {
		expect(() =>
			frameStats({
				data: solidFrame({ r: 0, g: 0, b: 0 }),
				width: 5,
				height: 4,
			}),
		).toThrow(RangeError);
	});
});

describe("autoAdjust", () => {
	test("a narrow 0.2..0.6 range asks for full contrast and a lift", () => {
		expect(
			autoAdjust({ stats: statsWith({ low: 0.2, high: 0.6 }) }),
		).toMatchObject({ contrast: 50, brightness: 25 });
	});

	test("an already-full 0.02..0.98 range is left alone", () => {
		expect(
			autoAdjust({ stats: statsWith({ low: 0.02, high: 0.98 }) }),
		).toMatchObject({ contrast: 0, brightness: 0 });
	});

	test("a bright 0.3..0.9 range asks for full contrast and a pull-down", () => {
		expect(
			autoAdjust({ stats: statsWith({ low: 0.3, high: 0.9 }) }),
		).toMatchObject({ contrast: 50, brightness: -25 });
	});

	test("a 0.1..0.82 range asks for the gain it actually needs", () => {
		expect(
			autoAdjust({ stats: statsWith({ low: 0.1, high: 0.82 }) }),
		).toMatchObject({ contrast: 28, brightness: 10 });
	});

	test("a flat 0.5..0.51 picture is left at zero contrast and brightness", () => {
		expect(
			autoAdjust({ stats: statsWith({ low: 0.5, high: 0.51 }) }),
		).toMatchObject({ contrast: 0, brightness: 0 });
	});

	test("contrast never goes negative, even for an already-wide range", () => {
		expect(
			autoAdjust({ stats: statsWith({ low: 0.01, high: 0.99 }) }).contrast,
		).toBe(0);
	});

	test("the temperature is the grey-world solve of the frame's mean", () => {
		const stats = frameStats({
			data: solidFrame({ r: 200, g: 150, b: 100 }),
			width: 4,
			height: 4,
		});

		expect(autoAdjust({ stats }).temperature).toBe(
			neutralTemperature({ rgb: stats.mean }),
		);
	});
});
