import { describe, expect, test } from "bun:test";
import {
	detectSceneCuts,
	frameHistogram,
	shotsFromCuts,
	type SceneCut,
} from "@/media-index";

const SIZE = 8;
const PIXELS = SIZE * SIZE;
const FPS = 30;

function solidFrame({
	red,
	green,
	blue,
}: {
	red: number;
	green: number;
	blue: number;
}): Uint8ClampedArray {
	const frame = new Uint8ClampedArray(PIXELS * 4);
	for (let pixel = 0; pixel < PIXELS; pixel++) {
		frame[pixel * 4] = red;
		frame[pixel * 4 + 1] = green;
		frame[pixel * 4 + 2] = blue;
		frame[pixel * 4 + 3] = 255;
	}
	return frame;
}

function whitePixelFrame({
	whitePixels,
}: {
	whitePixels: number;
}): Uint8ClampedArray {
	const frame = new Uint8ClampedArray(PIXELS * 4);
	for (let pixel = 0; pixel < PIXELS; pixel++) {
		const value = pixel < whitePixels ? 255 : 0;
		frame[pixel * 4] = value;
		frame[pixel * 4 + 1] = value;
		frame[pixel * 4 + 2] = value;
		frame[pixel * 4 + 3] = 255;
	}
	return frame;
}

function histogramOf({ frame }: { frame: Uint8ClampedArray }): Float32Array {
	return frameHistogram({ rgba: frame, width: SIZE, height: SIZE });
}

function timesFor({ frameCount }: { frameCount: number }): number[] {
	return Array.from({ length: frameCount }, (_, index) => index / FPS);
}

const RED = solidFrame({ red: 255, green: 0, blue: 0 });
const BLUE = solidFrame({ red: 0, green: 0, blue: 255 });
const GREEN = solidFrame({ red: 0, green: 255, blue: 0 });
const WHITE = solidFrame({ red: 255, green: 255, blue: 255 });

describe("detectSceneCuts", () => {
	test("finds the two colour changes in a 30 fps three-shot sequence", () => {
		const frames = [
			...Array.from({ length: 30 }, () => RED),
			...Array.from({ length: 30 }, () => BLUE),
			...Array.from({ length: 30 }, () => GREEN),
		];
		const times = timesFor({ frameCount: frames.length });
		const histograms = frames.map((frame) => histogramOf({ frame }));

		const cuts = detectSceneCuts({ histograms, times });

		expect(cuts.map((cut) => cut.time)).toEqual([times[30], times[60]]);
		expect(cuts.map((cut) => cut.score)).toEqual([0.6667, 0.6667]);
	});

	test("turns those cuts into three one-second shots", () => {
		const frames = [
			...Array.from({ length: 30 }, () => RED),
			...Array.from({ length: 30 }, () => BLUE),
			...Array.from({ length: 30 }, () => GREEN),
		];
		const times = timesFor({ frameCount: frames.length });
		const histograms = frames.map((frame) => histogramOf({ frame }));

		const cuts = detectSceneCuts({ histograms, times });
		const shots = shotsFromCuts({ cuts, duration: 3 });

		expect(shots).toEqual([
			{ start: 0, end: 1 },
			{ start: 1, end: 2 },
			{ start: 2, end: 3 },
		]);
	});

	test("returns one shot for a clip with no cuts", () => {
		const cuts: SceneCut[] = [];
		expect(shotsFromCuts({ cuts, duration: 2.5 })).toEqual([
			{ start: 0, end: 2.5 },
		]);
	});

	test("ignores frame-to-frame noise and keeps only the real cut", () => {
		const noiseA = histogramOf({ frame: whitePixelFrame({ whitePixels: 32 }) });
		const noiseB = histogramOf({ frame: whitePixelFrame({ whitePixels: 38 }) });
		const black = histogramOf({ frame: whitePixelFrame({ whitePixels: 0 }) });

		const frames = Array.from({ length: 20 }, (_, index) =>
			index % 2 === 0 ? noiseA : noiseB,
		);
		const histograms = [...frames, ...Array.from({ length: 5 }, () => black)];
		const times = timesFor({ frameCount: histograms.length });

		const cuts = detectSceneCuts({ histograms, times });

		expect(cuts).toHaveLength(1);
		expect(cuts[0].time).toBe(times[20]);
	});

	test("collapses a one-frame white flash into a single cut", () => {
		const frames = [
			...Array.from({ length: 20 }, () => RED),
			WHITE,
			...Array.from({ length: 19 }, () => RED),
		];
		const histograms = frames.map((frame) => histogramOf({ frame }));
		const times = timesFor({ frameCount: frames.length });

		const merged = detectSceneCuts({ histograms, times });
		expect(merged).toHaveLength(1);
		expect(merged[0].time).toBe(times[20]);

		const unmerged = detectSceneCuts({
			histograms,
			times,
			options: { minShotSeconds: 0 },
		});
		expect(unmerged.map((cut) => cut.time)).toEqual([times[20], times[21]]);
		expect(unmerged[1].time - unmerged[0].time).toBeCloseTo(1 / FPS, 6);
	});

	test("keeps only the outlier distance in busy footage", () => {
		const whiteCounts = [
			...Array.from({ length: 8 }, () => [32, 58]).flat(),
			0,
			26,
			52,
			26,
			52,
		];
		const histograms = whiteCounts.map((whitePixels) =>
			histogramOf({ frame: whitePixelFrame({ whitePixels }) }),
		);
		const times = timesFor({ frameCount: histograms.length });

		const cuts = detectSceneCuts({
			histograms,
			times,
			options: { adaptiveFactor: 2 },
		});

		expect(cuts).toHaveLength(1);
		expect(cuts[0].time).toBe(times[16]);
		expect(cuts[0].score).toBe(0.9063);
	});

	test("never mutates its inputs", () => {
		const histograms = [
			histogramOf({ frame: RED }),
			histogramOf({ frame: BLUE }),
			histogramOf({ frame: GREEN }),
		];
		const times = timesFor({ frameCount: histograms.length });
		const histogramSnapshots = histograms.map((histogram) =>
			Array.from(histogram),
		);
		const timesSnapshot = [...times];

		detectSceneCuts({ histograms, times });

		expect(times).toEqual(timesSnapshot);
		histograms.forEach((histogram, index) => {
			expect(Array.from(histogram)).toEqual(histogramSnapshots[index]);
		});
	});
});

describe("detectSceneCuts validation", () => {
	const histograms = [
		histogramOf({ frame: RED }),
		histogramOf({ frame: BLUE }),
	];
	const times = timesFor({ frameCount: 2 });

	test("throws when histograms and times length differ", () => {
		expect(() => detectSceneCuts({ histograms, times: [0, 1, 2] })).toThrow(
			RangeError,
		);
	});

	test("throws when times are not strictly increasing", () => {
		expect(() => detectSceneCuts({ histograms, times: [0, 0] })).toThrow(
			RangeError,
		);
		expect(() => detectSceneCuts({ histograms, times: [1, 0.5] })).toThrow(
			RangeError,
		);
	});

	test("throws when an option is out of range", () => {
		expect(() =>
			detectSceneCuts({ histograms, times, options: { threshold: 0 } }),
		).toThrow(RangeError);
		expect(() =>
			detectSceneCuts({ histograms, times, options: { threshold: 1.5 } }),
		).toThrow(RangeError);
		expect(() =>
			detectSceneCuts({
				histograms,
				times,
				options: { minShotSeconds: -1 },
			}),
		).toThrow(RangeError);
		expect(() =>
			detectSceneCuts({ histograms, times, options: { adaptiveWindow: 0 } }),
		).toThrow(RangeError);
		expect(() =>
			detectSceneCuts({
				histograms,
				times,
				options: { adaptiveWindow: 1.5 },
			}),
		).toThrow(RangeError);
		expect(() =>
			detectSceneCuts({ histograms, times, options: { adaptiveFactor: 0.5 } }),
		).toThrow(RangeError);
	});

	test("leaves inputs untouched when it throws", () => {
		const timesSnapshot = [...times];

		expect(() =>
			detectSceneCuts({ histograms, times, options: { threshold: 0 } }),
		).toThrow(RangeError);

		expect(times).toEqual(timesSnapshot);
		expect(histograms).toHaveLength(2);
	});
});

describe("detectSceneCuts start boundary", () => {
	test("drops a cut closer than minShotSeconds to the start of the footage", () => {
		const frames = [
			...Array.from({ length: 5 }, () => RED),
			...Array.from({ length: 60 }, () => BLUE),
		];
		const histograms = frames.map((frame) => histogramOf({ frame }));
		const times = timesFor({ frameCount: frames.length });

		expect(detectSceneCuts({ histograms, times })).toEqual([]);
		expect(
			detectSceneCuts({
				histograms,
				times,
				options: { minShotSeconds: 0 },
			}).map((cut) => cut.time),
		).toEqual([times[5]]);
	});
});
