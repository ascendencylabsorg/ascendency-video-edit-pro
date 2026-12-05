/* eslint-disable opencut/prefer-object-params -- test fixtures read best with positional arguments. */
import { describe, expect, test } from "bun:test";
import type { MediaTime } from "@/wasm";
import {
	durationLimits,
	nextClipOf,
	parseSecondsInput,
	secondsToDisplay,
} from "../duration-field";

const SEC = 120_000;
// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- MediaTime is a plain number at runtime.
const mt = (value: number): MediaTime => value as MediaTime;
const asTicks = (value: MediaTime | null): number | null =>
	value === null ? null : Number(value);

function clip(id: string, startSeconds: number, durationSeconds = 10) {
	return {
		id,
		startTime: mt(startSeconds * SEC),
		duration: mt(durationSeconds * SEC),
	};
}

describe("nextClipOf", () => {
	test("finds the following clip regardless of array order", () => {
		const b = clip("B", 10);
		const a = clip("A", 0);
		const c = clip("C", 20);
		const elements = [b, a, c];

		expect(nextClipOf(elements, "A")?.id).toBe("B");
		expect(nextClipOf(elements, "B")?.id).toBe("C");
		expect(nextClipOf(elements, "C")).toBeUndefined();
	});

	test("does not mutate the caller's array", () => {
		const elements = [clip("B", 10), clip("A", 0), clip("C", 20)];
		const order = elements.map((element) => element.id);

		nextClipOf(elements, "A");

		expect(elements.map((element) => element.id)).toEqual(order);
	});

	test("unknown ids have no following clip", () => {
		expect(nextClipOf([clip("A", 0)], "missing")).toBeUndefined();
	});
});

describe("durationLimits", () => {
	test("min is a tenth of a second and max is half the shorter clip", () => {
		expect(durationLimits(mt(10 * SEC), mt(4 * SEC))).toEqual({
			min: 0.1,
			max: 2,
		});
	});

	test("max is capped at five seconds", () => {
		expect(durationLimits(mt(20 * SEC), mt(20 * SEC)).max).toBe(5);
	});
});

describe("secondsToDisplay", () => {
	test("renders one decimal place", () => {
		expect(secondsToDisplay(60_000)).toBe("0.5");
		expect(secondsToDisplay(120_000)).toBe("1.0");
	});

	test("rounds to the nearest tenth", () => {
		expect(secondsToDisplay(6_000)).toBe("0.1");
	});
});

describe("parseSecondsInput", () => {
	test("clamps typed seconds onto the allowed range", () => {
		const ten = mt(10 * SEC);
		expect(asTicks(parseSecondsInput("0.75", ten, ten))).toBe(96_000);
		expect(asTicks(parseSecondsInput("9", ten, mt(4 * SEC)))).toBe(240_000);
	});

	test("rejects text that is not a number", () => {
		expect(parseSecondsInput("abc", mt(10 * SEC), mt(10 * SEC))).toBeNull();
	});

	test("a zero duration becomes the minimum", () => {
		expect(asTicks(parseSecondsInput("0", mt(10 * SEC), mt(10 * SEC)))).toBe(
			12_000,
		);
	});
});
