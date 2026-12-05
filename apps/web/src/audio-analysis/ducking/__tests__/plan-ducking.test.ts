import { describe, expect, test } from "bun:test";
import {
	DEFAULT_DUCKING,
	type GainPoint,
	gainAt,
	planDucking,
} from "../plan-ducking";

const points = (pairs: [number, number][]): GainPoint[] =>
	pairs.map(([time, gainDb]) => ({ time, gainDb }));

describe("planDucking", () => {
	test("no speech leaves the music flat", () => {
		expect(planDucking({ speech: [], duration: 10 })).toEqual(
			points([
				[0, 0],
				[10, 0],
			]),
		);
	});

	test("one phrase dips once and eases back after the hold", () => {
		// attack 0.25, hold 0.3, release 0.6, depth -12
		expect(
			planDucking({ speech: [{ start: 2, end: 4 }], duration: 10 }),
		).toEqual(
			points([
				[0, 0],
				[1.75, 0],
				[2, -12],
				[4.3, -12],
				[4.9, 0],
				[10, 0],
			]),
		);
	});

	test("close phrases share one dip instead of pumping", () => {
		const result = planDucking({
			speech: [
				{ start: 2, end: 3 },
				{ start: 3.5, end: 5 },
			],
			duration: 10,
		});

		expect(result).toEqual(
			points([
				[0, 0],
				[1.75, 0],
				[2, -12],
				[5.3, -12],
				[5.9, 0],
				[10, 0],
			]),
		);
	});

	test("phrases far apart get one dip each", () => {
		const result = planDucking({
			speech: [
				{ start: 2, end: 3 },
				{ start: 6, end: 7 },
			],
			duration: 10,
		});

		expect(result).toEqual(
			points([
				[0, 0],
				[1.75, 0],
				[2, -12],
				[3.3, -12],
				[3.9, 0],
				[5.75, 0],
				[6, -12],
				[7.3, -12],
				[7.9, 0],
				[10, 0],
			]),
		);
	});

	test("speech at time 0 is already ducked at the first point", () => {
		const result = planDucking({
			speech: [{ start: 0, end: 1 }],
			duration: 10,
		});

		expect(result[0]).toEqual({ time: 0, gainDb: -12 });
		expect(result[1]).toEqual({ time: 1.3, gainDb: -12 });
	});

	test("a phrase just after 0 meets the attack ramp partway down", () => {
		const result = planDucking({
			speech: [{ start: 0.1, end: 1 }],
			duration: 10,
		});

		// Ramp runs (-0.15, 0) -> (0.1, -12); at t = 0 that is -7.2 dB.
		expect(result[0]).toEqual({ time: 0, gainDb: -7.2 });
		expect(result[1]).toEqual({ time: 0.1, gainDb: -12 });
	});

	test("a phrase running past the clip holds its dip to the last point", () => {
		const result = planDucking({
			speech: [{ start: 8, end: 12 }],
			duration: 10,
		});

		expect(result[result.length - 1]).toEqual({ time: 10, gainDb: -12 });
	});

	test("times stay strictly increasing and gains stay at or below 0", () => {
		const result = planDucking({
			speech: [
				{ start: 6, end: 7 },
				{ start: 2, end: 3 },
				{ start: 2, end: 3 },
				{ start: 9.9, end: 9.95 },
			],
			duration: 10,
		});

		for (let i = 1; i < result.length; i++) {
			expect(result[i].time).toBeGreaterThan(result[i - 1].time);
		}
		for (const point of result) {
			expect(point.gainDb).toBeLessThanOrEqual(0);
		}
		expect(result[0].time).toBe(0);
		expect(result[result.length - 1].time).toBe(10);
	});

	test("custom depth is used", () => {
		const result = planDucking({
			speech: [{ start: 2, end: 4 }],
			duration: 10,
			options: { depthDb: -18 },
		});

		expect(result).toEqual(
			points([
				[0, 0],
				[1.75, 0],
				[2, -18],
				[4.3, -18],
				[4.9, 0],
				[10, 0],
			]),
		);
	});

	test("rejects a positive depth", () => {
		expect(() =>
			planDucking({
				speech: [],
				duration: 10,
				options: { depthDb: 3 },
			}),
		).toThrow(RangeError);
	});

	test("rejects a bad duration or a negative timing", () => {
		expect(() => planDucking({ speech: [], duration: 0 })).toThrow(RangeError);
		expect(() => planDucking({ speech: [], duration: Number.NaN })).toThrow(
			RangeError,
		);
		expect(() =>
			planDucking({ speech: [], duration: 10, options: { attackSeconds: -1 } }),
		).toThrow(RangeError);
		expect(() =>
			planDucking({
				speech: [],
				duration: 10,
				options: { releaseSeconds: -0.5 },
			}),
		).toThrow(RangeError);
		expect(() =>
			planDucking({ speech: [], duration: 10, options: { holdSeconds: -0.5 } }),
		).toThrow(RangeError);
	});

	test("the input speech array is left untouched", () => {
		const speech = [
			{ start: 4, end: 5 },
			{ start: 1, end: 2 },
		];
		const snapshot = speech.map((range) => ({ ...range }));

		planDucking({ speech, duration: 10 });

		expect(speech).toEqual(snapshot);
		expect(speech[0]).toEqual({ start: 4, end: 5 });
		expect(DEFAULT_DUCKING.depthDb).toBe(-12);
	});

	test("a release cut off by the end of the clip ends partway up the ramp", () => {
		// Speech [8, 9.5] + hold 0.3 -> dip ends at 9.8; the 0.6 s release would
		// reach 0 dB at 10.4, so at 10 s it is a third of the way up: -8 dB.
		expect(
			planDucking({ speech: [{ start: 8, end: 9.5 }], duration: 10 }),
		).toEqual(
			points([
				[0, 0],
				[7.75, 0],
				[8, -12],
				[9.8, -12],
				[10, -8],
			]),
		);
	});
});

describe("gainAt", () => {
	test("interpolates linearly in dB along the attack ramp", () => {
		const envelope = planDucking({
			speech: [{ start: 2, end: 4 }],
			duration: 10,
		});

		expect(gainAt(envelope, 1.875)).toBe(-6);
	});

	test("clamps outside the envelope", () => {
		const envelope = planDucking({
			speech: [{ start: 2, end: 4 }],
			duration: 10,
		});

		expect(gainAt(envelope, 0)).toBe(0);
		expect(gainAt(envelope, 3)).toBe(-12);
		expect(gainAt(envelope, 100)).toBe(0);
	});
});
