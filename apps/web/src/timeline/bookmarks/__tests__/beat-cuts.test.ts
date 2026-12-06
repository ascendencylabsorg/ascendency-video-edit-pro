import { describe, expect, test } from "bun:test";
import { MIN_BEAT_SEGMENT_TICKS, planBeatCuts } from "../beat-cuts";

const PER_SECOND = 120_000;
const s = (seconds: number): number => seconds * PER_SECOND;

describe("planBeatCuts", () => {
	test("keeps only the beats strictly inside the clip", () => {
		const cuts = planBeatCuts({
			times: [s(10), s(11), s(12), s(13), s(14)],
			startTime: s(10),
			duration: s(4),
		});

		expect(cuts).toEqual([s(11), s(12), s(13)]);
	});

	test("sorts and de-duplicates the times it is given", () => {
		const cuts = planBeatCuts({
			times: [s(12), s(11), s(12)],
			startTime: s(10),
			duration: s(4),
		});

		expect(cuts).toEqual([s(11), s(12)]);
	});

	test("drops a cut that would leave a piece shorter than the minimum segment", () => {
		const cuts = planBeatCuts({
			times: [s(11), s(11.1), s(12)],
			startTime: s(10),
			duration: s(4),
		});

		expect(cuts).toEqual([s(11), s(12)]);
	});

	test("drops a cut that sits too close to the end of the clip", () => {
		const cuts = planBeatCuts({
			times: [s(11), s(11.9)],
			startTime: s(10),
			duration: s(2),
		});

		expect(cuts).toEqual([s(11)]);
	});

	test("honours a smaller minimum segment", () => {
		const cuts = planBeatCuts({
			times: [s(11), s(11.1)],
			startTime: s(10),
			duration: s(4),
			minSegmentTicks: 1,
		});

		expect(cuts).toEqual([s(11), s(11.1)]);
	});

	test("rejects a non-positive or non-finite minimum segment", () => {
		expect(() =>
			planBeatCuts({
				times: [s(11)],
				startTime: s(10),
				duration: s(4),
				minSegmentTicks: 0,
			}),
		).toThrow(RangeError);

		expect(() =>
			planBeatCuts({
				times: [s(11)],
				startTime: s(10),
				duration: s(4),
				minSegmentTicks: Number.NaN,
			}),
		).toThrow(RangeError);
	});

	test("rejects a non-positive duration", () => {
		expect(() =>
			planBeatCuts({ times: [s(11)], startTime: s(10), duration: 0 }),
		).toThrow(RangeError);
	});

	test("does not mutate the times it is given", () => {
		const times = [s(12), s(11), s(12)];
		const timesCopy = structuredClone(times);

		planBeatCuts({ times, startTime: s(10), duration: s(4) });

		expect(times).toEqual(timesCopy);
	});

	test("defaults to a quarter-second minimum segment", () => {
		expect(MIN_BEAT_SEGMENT_TICKS).toBe(s(0.25));
	});
});
