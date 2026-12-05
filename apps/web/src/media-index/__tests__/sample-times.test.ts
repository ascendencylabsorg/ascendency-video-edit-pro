import { describe, expect, test } from "bun:test";
import { SAMPLE_DEFAULTS, planSampleTimes, sampleSize } from "../sample-times";

function strictlyIncreasing(times: number[]): boolean {
	return times.every((time, index) => index === 0 || time > times[index - 1]);
}

describe("planSampleTimes", () => {
	test("samples every 1/fps for the whole clip", () => {
		const times = planSampleTimes({ duration: 10, fps: 4 });

		expect(times).toHaveLength(40);
		expect(times[0]).toBe(0);
		expect(times.at(-1)).toBe(9.75);
		expect(strictlyIncreasing(times)).toBe(true);
		for (const [index, time] of times.entries()) {
			expect(time).toBeCloseTo(index / 4, 6);
		}
	});

	test("lowers the rate evenly so exactly maxFrames cover the clip", () => {
		const times = planSampleTimes({ duration: 10, fps: 4, maxFrames: 10 });

		expect(times).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
	});

	test("defaults to four frames a second", () => {
		expect(SAMPLE_DEFAULTS).toEqual({ fps: 4, maxFrames: 3600, width: 64 });
		expect(planSampleTimes({ duration: 1 })).toEqual([0, 0.25, 0.5, 0.75]);
	});

	test("a clip shorter than one step still samples its start", () => {
		expect(planSampleTimes({ duration: 0.1 })).toEqual([0]);
	});

	test("a zero-length clip has no frames", () => {
		expect(planSampleTimes({ duration: 0 })).toEqual([]);
	});

	test("keeps every time inside the clip when the rate does not divide it", () => {
		const times = planSampleTimes({ duration: 10.1, fps: 4 });

		expect(times.at(-1)).toBe(10);
		expect(times.every((time) => time < 10.1)).toBe(true);
		expect(strictlyIncreasing(times)).toBe(true);
	});

	test("rejects inputs that cannot produce a plan", () => {
		expect(() => planSampleTimes({ duration: -1 })).toThrow(RangeError);
		expect(() => planSampleTimes({ duration: Number.NaN })).toThrow(RangeError);
		expect(() =>
			planSampleTimes({ duration: Number.POSITIVE_INFINITY }),
		).toThrow(RangeError);
		expect(() => planSampleTimes({ duration: 1, fps: 0 })).toThrow(RangeError);
		expect(() => planSampleTimes({ duration: 1, fps: -2 })).toThrow(RangeError);
		expect(() => planSampleTimes({ duration: 1, maxFrames: 0 })).toThrow(
			RangeError,
		);
		expect(() => planSampleTimes({ duration: 1, maxFrames: 2.5 })).toThrow(
			RangeError,
		);
	});
});

describe("sampleSize", () => {
	test("keeps the aspect ratio at the default width", () => {
		expect(sampleSize({ videoWidth: 1920, videoHeight: 1080 })).toEqual({
			width: 64,
			height: 36,
		});
	});

	test("never upscales past the video's own width", () => {
		expect(sampleSize({ videoWidth: 40, videoHeight: 30 })).toEqual({
			width: 40,
			height: 30,
		});
	});

	test("honours an explicit width", () => {
		expect(
			sampleSize({ videoWidth: 1920, videoHeight: 1080, width: 128 }),
		).toEqual({ width: 128, height: 72 });
	});

	test("keeps at least one row of pixels for very wide videos", () => {
		expect(sampleSize({ videoWidth: 1920, videoHeight: 10 })).toEqual({
			width: 64,
			height: 1,
		});
	});

	test("rejects non-positive sizes", () => {
		expect(() => sampleSize({ videoWidth: 0, videoHeight: 1080 })).toThrow(
			RangeError,
		);
		expect(() => sampleSize({ videoWidth: 1920, videoHeight: -1 })).toThrow(
			RangeError,
		);
		expect(() =>
			sampleSize({ videoWidth: 1920, videoHeight: 1080, width: 0 }),
		).toThrow(RangeError);
	});
});
