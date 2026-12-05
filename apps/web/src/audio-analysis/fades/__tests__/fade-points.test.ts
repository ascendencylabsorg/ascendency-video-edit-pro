import { describe, expect, it } from "bun:test";
import { FADE_POINTS_PER_SECOND, fadeGainPoints } from "..";

describe("FADE_POINTS_PER_SECOND", () => {
	it("is twenty points per second", () => {
		expect(FADE_POINTS_PER_SECOND).toBe(20);
	});
});

describe("fadeGainPoints", () => {
	it("walks a linear one-second fade in at 20 points per second", () => {
		const points = fadeGainPoints({
			shape: "linear",
			inSeconds: 1,
			outSeconds: 0,
			durationSeconds: 10,
		});

		expect(points).toHaveLength(21);
		expect(points[0]).toEqual({ time: 0, gainDb: -60 });
		expect(points[20]).toEqual({ time: 1, gainDb: 0 });
		expect(points.map((point) => point.time)).toEqual(
			Array.from({ length: 21 }, (_, index) => Math.round(index * 5) / 100),
		);
		expect(points.some((point) => point.time === 9)).toBe(false);
	});

	it("adds the flat-middle point at the start of the fade out", () => {
		const points = fadeGainPoints({
			shape: "linear",
			inSeconds: 1,
			outSeconds: 1,
			durationSeconds: 10,
		});

		expect(points).toHaveLength(42);
		expect(points.find((point) => point.time === 9)).toEqual({
			time: 9,
			gainDb: 0,
		});
		expect(points[points.length - 1]).toEqual({ time: 10, gainDb: -60 });
	});

	it("sends an equal-power fade through -3.0103 dB at the halfway point", () => {
		const points = fadeGainPoints({
			shape: "equal-power",
			inSeconds: 1,
			outSeconds: 0,
			durationSeconds: 10,
		});

		const half = points.find((point) => point.time === 0.5);
		expect(half?.gainDb).toBeCloseTo(20 * Math.log10(Math.sin(Math.PI / 4)), 4);
		expect(half?.gainDb).toBeCloseTo(-3.0103, 4);
	});

	it("shrinks fades that overlap so they fit the clip", () => {
		const points = fadeGainPoints({
			shape: "linear",
			inSeconds: 6,
			outSeconds: 6,
			durationSeconds: 10,
		});

		expect(points[0]).toEqual({ time: 0, gainDb: -60 });
		expect(points[points.length - 1]).toEqual({ time: 10, gainDb: -60 });
		const fiveSecond = points.filter((point) => point.time === 5);
		expect(fiveSecond).toEqual([{ time: 5, gainDb: 0 }]);
		expect(points).toHaveLength(201);
	});

	it("produces no points when both fades are zero", () => {
		expect(
			fadeGainPoints({
				shape: "linear",
				inSeconds: 0,
				outSeconds: 0,
				durationSeconds: 10,
			}),
		).toEqual([]);
	});

	it("returns strictly increasing, deduped times", () => {
		const points = fadeGainPoints({
			shape: "s-curve",
			inSeconds: 5,
			outSeconds: 5,
			durationSeconds: 10,
		});
		const times = points.map((point) => point.time);
		expect([...times].sort((left, right) => left - right)).toEqual(times);
		expect(new Set(times).size).toBe(times.length);
		expect(points.length).toBeGreaterThan(0);
	});

	it("rejects negative or non-finite inputs and a non-positive duration", () => {
		expect(() =>
			fadeGainPoints({
				shape: "linear",
				inSeconds: -1,
				outSeconds: 0,
				durationSeconds: 10,
			}),
		).toThrow(RangeError);
		expect(() =>
			fadeGainPoints({
				shape: "linear",
				inSeconds: 0,
				outSeconds: -1,
				durationSeconds: 10,
			}),
		).toThrow(RangeError);
		expect(() =>
			fadeGainPoints({
				shape: "linear",
				inSeconds: Number.NaN,
				outSeconds: 0,
				durationSeconds: 10,
			}),
		).toThrow(RangeError);
		expect(() =>
			fadeGainPoints({
				shape: "linear",
				inSeconds: 1,
				outSeconds: Number.POSITIVE_INFINITY,
				durationSeconds: 10,
			}),
		).toThrow(RangeError);
		expect(() =>
			fadeGainPoints({
				shape: "linear",
				inSeconds: 1,
				outSeconds: 0,
				durationSeconds: 0,
			}),
		).toThrow(RangeError);
		expect(() =>
			fadeGainPoints({
				shape: "linear",
				inSeconds: 1,
				outSeconds: 0,
				durationSeconds: Number.NaN,
			}),
		).toThrow(RangeError);
	});
});
