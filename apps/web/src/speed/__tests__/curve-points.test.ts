import { describe, expect, test } from "bun:test";
import {
	addCurvePoint,
	removeCurvePoint,
	setCurvePoint,
} from "@/speed/curve-points";
import type { RetimeConfig } from "@/timeline";

function buildCurveRetime({
	points,
	sourceSpan = 10,
}: {
	points: number[];
	sourceSpan?: number;
}): RetimeConfig {
	return { rate: 1, curve: { points, sourceSpan } };
}

describe("setCurvePoint", () => {
	test("sets one point rounded to 2 decimals without mutating the input", () => {
		const retime = buildCurveRetime({ points: [1, 2, 3] });

		const next = setCurvePoint({ retime, index: 1, value: 3.456 });

		expect(next?.curve?.points).toEqual([1, 3.46, 3]);
		expect(retime.curve?.points).toEqual([1, 2, 3]);
	});

	test("clamps values above the maximum", () => {
		const retime = buildCurveRetime({ points: [1, 2] });

		expect(
			setCurvePoint({ retime, index: 0, value: 50 })?.curve?.points,
		).toEqual([10, 2]);
	});

	test("clamps values below the minimum", () => {
		const retime = buildCurveRetime({ points: [1, 2] });

		expect(
			setCurvePoint({ retime, index: 1, value: 0 })?.curve?.points,
		).toEqual([1, 0.1]);
	});

	test("leaves the retime unchanged for a non-finite value", () => {
		const retime = buildCurveRetime({ points: [1, 2] });

		expect(setCurvePoint({ retime, index: 0, value: NaN })).toBe(retime);
	});

	test("leaves the retime unchanged for an out of range index", () => {
		const retime = buildCurveRetime({ points: [1, 1, 1, 1, 1] });

		expect(setCurvePoint({ retime, index: 9, value: 3 })).toBe(retime);
	});

	test("leaves the retime unchanged when there is no curve", () => {
		const retime: RetimeConfig = { rate: 2 };

		expect(setCurvePoint({ retime, index: 0, value: 3 })).toBe(retime);
	});

	test("keeps the source span", () => {
		const retime = buildCurveRetime({ points: [1, 2], sourceSpan: 12.5 });

		expect(
			setCurvePoint({ retime, index: 0, value: 2 })?.curve?.sourceSpan,
		).toBe(12.5);
	});
});

describe("addCurvePoint", () => {
	test("appends a copy of the last point", () => {
		const retime = buildCurveRetime({ points: [1, 2] });

		expect(addCurvePoint({ retime })?.curve?.points).toEqual([1, 2, 2]);
	});

	test("leaves the retime unchanged at the maximum point count", () => {
		const retime = buildCurveRetime({
			points: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
		});

		expect(addCurvePoint({ retime })).toBe(retime);
	});

	test("keeps the source span", () => {
		const retime = buildCurveRetime({ points: [1, 2], sourceSpan: 7 });

		expect(addCurvePoint({ retime })?.curve?.sourceSpan).toBe(7);
	});
});

describe("removeCurvePoint", () => {
	test("removes the point at the index", () => {
		const retime = buildCurveRetime({ points: [1, 2, 3] });

		expect(removeCurvePoint({ retime, index: 0 })?.curve?.points).toEqual([
			2, 3,
		]);
	});

	test("leaves the retime unchanged at the minimum point count", () => {
		const retime = buildCurveRetime({ points: [1, 2] });

		expect(removeCurvePoint({ retime, index: 0 })).toBe(retime);
	});

	test("keeps the source span", () => {
		const retime = buildCurveRetime({ points: [1, 2, 3], sourceSpan: 9 });

		expect(removeCurvePoint({ retime, index: 1 })?.curve?.sourceSpan).toBe(9);
	});
});
