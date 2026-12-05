import { describe, expect, test } from "bun:test";
import {
	CUSTOM_CURVE,
	NO_CURVE,
	SPEED_CURVE_OPTIONS,
	curveChoiceOf,
	retimeForChoice,
} from "@/speed/curve-choice";
import {
	SPEED_CURVE_PRESETS,
	buildConstantRetime,
	buildCurveRetime,
} from "@/retime";
import type { RetimeConfig } from "@/timeline";

describe("curveChoiceOf", () => {
	test("reports no curve for an element without a retime", () => {
		expect(curveChoiceOf({ retime: undefined })).toBe(NO_CURVE);
	});

	test("reports no curve for a constant rate retime", () => {
		expect(curveChoiceOf({ retime: buildConstantRetime({ rate: 2 }) })).toBe(
			NO_CURVE,
		);
	});

	test("reports the preset id for a preset curve", () => {
		const retime = buildCurveRetime({ preset: "hero", sourceSpan: 10 });

		expect(curveChoiceOf({ retime })).toBe("hero");
	});

	test("reports custom for a curve that matches no preset", () => {
		const retime: RetimeConfig = {
			rate: 1,
			curve: { points: [1, 3], sourceSpan: 10 },
		};

		expect(curveChoiceOf({ retime })).toBe(CUSTOM_CURVE);
	});
});

describe("SPEED_CURVE_OPTIONS", () => {
	test("lists None first, every preset in key order, then Custom", () => {
		expect(SPEED_CURVE_OPTIONS).toHaveLength(10);
		expect(SPEED_CURVE_OPTIONS[0]).toEqual({ value: NO_CURVE, label: "None" });
		expect(SPEED_CURVE_OPTIONS.at(-1)).toEqual({
			value: CUSTOM_CURVE,
			label: "Custom",
		});
		expect(SPEED_CURVE_OPTIONS.map((option) => option.label)).toEqual([
			"None",
			"Ramp up",
			"Ramp down",
			"Montage",
			"Hero",
			"Bullet time",
			"Jump cut",
			"Flash in",
			"Flash out",
			"Custom",
		]);
	});
});

describe("retimeForChoice", () => {
	test("builds a preset curve over the clip's full source span", () => {
		const retime = retimeForChoice({
			choice: "flash-out",
			element: { duration: 4, retime: { rate: 2 } },
		});

		expect(retime?.curve?.sourceSpan).toBe(8);
		expect(retime?.curve?.points).toEqual([
			...SPEED_CURVE_PRESETS["flash-out"],
		]);
	});

	test("returns undefined when choosing none on a default element", () => {
		expect(
			retimeForChoice({ choice: NO_CURVE, element: { duration: 4 } }),
		).toBeUndefined();
	});

	test("keeps maintainPitch when choosing none", () => {
		const retime = retimeForChoice({
			choice: NO_CURVE,
			element: { duration: 4, retime: { rate: 2, maintainPitch: true } },
		});

		expect(retime).toEqual(
			buildConstantRetime({ rate: 1, maintainPitch: true }),
		);
	});

	test("returns the element's retime unchanged for an unknown choice", () => {
		const retime: RetimeConfig = { rate: 3 };
		const element = { duration: 4, retime };

		expect(retimeForChoice({ choice: "unrecognised", element })).toBe(retime);
	});

	test("builds a flat 1x curve when choosing custom without a curve", () => {
		const retime = retimeForChoice({
			choice: CUSTOM_CURVE,
			element: { duration: 4 },
		});

		expect(retime?.rate).toBe(1);
		expect(retime?.curve?.points).toEqual([1, 1, 1, 1, 1]);
		expect(retime?.curve?.sourceSpan).toBe(4);
	});

	test("returns the element's existing curve when choosing custom", () => {
		const retime: RetimeConfig = {
			rate: 1,
			curve: { points: [1, 3], sourceSpan: 10 },
		};

		expect(
			retimeForChoice({
				choice: CUSTOM_CURVE,
				element: { duration: 4, retime },
			}),
		).toBe(retime);
	});
});
