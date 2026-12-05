import { describe, expect, test } from "bun:test";
import {
	MIN_KEEP_SECONDS,
	MIN_SILENCE_TO_REMOVE_SECONDS,
	planSilenceRemoval,
} from "..";

const s = 120_000;
const fps30 = { numerator: 30, denominator: 1 };

/** The common shape: a 10 s clip that starts at 10 s on the timeline. */
const clip = (overrides: Record<string, unknown> = {}) => ({
	silent: [] as { start: number; end: number }[],
	startTime: 10 * s,
	duration: 10 * s,
	trimStart: 0,
	rate: 1,
	fps: fps30,
	...overrides,
});

describe("planSilenceRemoval", () => {
	test("exposes the default thresholds", () => {
		expect(MIN_SILENCE_TO_REMOVE_SECONDS).toBe(0.5);
		expect(MIN_KEEP_SECONDS).toBe(0.2);
	});

	test("cuts a 1.5 s pause out of the middle of the clip", () => {
		const { keep, removedTicks } = planSilenceRemoval(
			clip({ silent: [{ start: 2, end: 3.5 }] }),
		);

		expect(keep).toEqual([
			{ start: 10 * s, end: 12 * s },
			{ start: 13.5 * s, end: 20 * s },
		]);
		expect(removedTicks).toBe(1.5 * s);
	});

	test("keeps everything when there are no silent ranges", () => {
		const { keep, removedTicks } = planSilenceRemoval(clip());

		expect(keep).toEqual([{ start: 10 * s, end: 20 * s }]);
		expect(removedTicks).toBe(0);
	});

	test("leaves a 0.3 s silence alone (shorter than the 0.5 s minimum)", () => {
		const { keep, removedTicks } = planSilenceRemoval(
			clip({ silent: [{ start: 2, end: 2.3 }] }),
		);

		expect(keep).toEqual([{ start: 10 * s, end: 20 * s }]);
		expect(removedTicks).toBe(0);
	});

	test("shifts by trimStart: source 2 s is timeline 11 s", () => {
		const { keep, removedTicks } = planSilenceRemoval(
			clip({ silent: [{ start: 2, end: 3.5 }], trimStart: 1 * s }),
		);

		expect(keep).toEqual([
			{ start: 10 * s, end: 11 * s },
			{ start: 12.5 * s, end: 20 * s },
		]);
		expect(removedTicks).toBe(1.5 * s);
	});

	test("compresses by rate: source 2-4 s at 2x is timeline 11-12 s", () => {
		const { keep, removedTicks } = planSilenceRemoval(
			clip({ silent: [{ start: 2, end: 4 }], rate: 2 }),
		);

		expect(keep).toEqual([
			{ start: 10 * s, end: 11 * s },
			{ start: 12 * s, end: 20 * s },
		]);
		expect(removedTicks).toBe(1 * s);
	});

	test("drops silences that fall entirely outside the clip", () => {
		const { keep, removedTicks } = planSilenceRemoval(
			clip({
				silent: [
					{ start: -5, end: -1 },
					{ start: 15, end: 30 },
				],
			}),
		);

		expect(keep).toEqual([{ start: 10 * s, end: 20 * s }]);
		expect(removedTicks).toBe(0);
	});

	test("clamps a silence that covers the clip start", () => {
		const { keep, removedTicks } = planSilenceRemoval(
			clip({ silent: [{ start: -1, end: 3 }] }),
		);

		expect(keep).toEqual([{ start: 13 * s, end: 20 * s }]);
		expect(removedTicks).toBe(3 * s);
	});

	test("drops a 0.1 s scrap of speech between two silences", () => {
		const { keep, removedTicks } = planSilenceRemoval(
			clip({
				silent: [
					{ start: 2, end: 3 },
					{ start: 3.1, end: 4 },
				],
			}),
		);

		expect(keep).toEqual([
			{ start: 10 * s, end: 12 * s },
			{ start: 14 * s, end: 20 * s },
		]);
		expect(removedTicks).toBe(2 * s);
	});

	test("snaps both ends of a silence to the nearest frame", () => {
		// 2.01 s is frame 60.3, so the cut starts on frame 60 (timeline 12 s).
		const { keep } = planSilenceRemoval(
			clip({ silent: [{ start: 2.01, end: 3.0 }] }),
		);

		expect(keep).toEqual([
			{ start: 10 * s, end: 12 * s },
			{ start: 13 * s, end: 20 * s },
		]);
	});

	test("merges overlapping silences before cutting", () => {
		const { keep, removedTicks } = planSilenceRemoval(
			clip({
				silent: [
					{ start: 2, end: 3 },
					{ start: 2.5, end: 4 },
				],
			}),
		);

		expect(keep).toEqual([
			{ start: 10 * s, end: 12 * s },
			{ start: 14 * s, end: 20 * s },
		]);
		expect(removedTicks).toBe(2 * s);
	});

	test("removes the whole clip when every second is silent", () => {
		const { keep, removedTicks } = planSilenceRemoval(
			clip({ silent: [{ start: 0, end: 10 }] }),
		);

		expect(keep).toEqual([]);
		expect(removedTicks).toBe(10 * s);
	});

	test("rejects a non-positive or non-finite rate", () => {
		for (const rate of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
			expect(() => planSilenceRemoval(clip({ rate }))).toThrow(RangeError);
		}
	});

	test("rejects a non-positive duration and negative minimums", () => {
		expect(() => planSilenceRemoval(clip({ duration: 0 }))).toThrow(RangeError);
		expect(() => planSilenceRemoval(clip({ minSilenceSeconds: -0.1 }))).toThrow(
			RangeError,
		);
		expect(() => planSilenceRemoval(clip({ minKeepSeconds: -0.1 }))).toThrow(
			RangeError,
		);
	});

	test("never mutates the silent ranges it is given", () => {
		const silent = [
			{ start: 3.5, end: 4.5 },
			{ start: 2, end: 2.6 },
		];
		const snapshot = silent.map((range) => ({ ...range }));

		planSilenceRemoval(clip({ silent }));

		expect(silent).toEqual(snapshot);
	});
});
