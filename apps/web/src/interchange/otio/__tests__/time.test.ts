import { describe, expect, test } from "bun:test";
import {
	fromRational,
	otioRate,
	TICKS_PER_SECOND,
	toRange,
	toRational,
} from "../time";

const S = TICKS_PER_SECOND;

describe("toRational", () => {
	test("30 fps maps one second of ticks to value 30", () => {
		expect(toRational(S, 30)).toEqual({
			OTIO_SCHEMA: "RationalTime.1",
			value: 30,
			rate: 30,
		});
	});

	test("keeps fractional values at 30000/1001", () => {
		const rate = otioRate({ numerator: 30000, denominator: 1001 });
		const value = toRational(60_000, rate).value;
		expect(value).toBeCloseTo(14.985014985, 9);
		expect(Number.isInteger(value)).toBe(false);
	});

	test("zero ticks is value zero", () => {
		expect(toRational(0, 30).value).toBe(0);
	});
});

describe("toRange", () => {
	test("carries start and duration at the same rate", () => {
		expect(toRange(S, 2 * S, 30)).toEqual({
			OTIO_SCHEMA: "TimeRange.1",
			start_time: { OTIO_SCHEMA: "RationalTime.1", value: 30, rate: 30 },
			duration: { OTIO_SCHEMA: "RationalTime.1", value: 60, rate: 30 },
		});
	});
});

describe("fromRational", () => {
	test("round-trips tick counts within one tick", () => {
		// Deterministic pseudo-random ticks: the same cases every run.
		let seed = 42;
		const next = () => {
			seed = (seed * 1103515245 + 12345) % 2147483648;
			return seed;
		};

		for (let index = 0; index < 1000; index++) {
			const ticks = 1 + (next() % 1_000_000);
			const back = fromRational(toRational(ticks, 30));
			expect(Math.abs(back - ticks)).toBeLessThanOrEqual(1);
		}
	});
});
