import { describe, expect, test } from "bun:test";
import {
	coerceParamValue,
	getParamNumericRange,
	type ParamDefinition,
} from "@/params";

const percentDisplay: ParamDefinition = {
	key: "strength",
	label: "Intensity",
	type: "number",
	default: 1,
	min: 0,
	max: 100,
	step: 1,
	displayMultiplier: 100,
};

const plain: ParamDefinition = {
	key: "opacity",
	label: "Opacity",
	type: "number",
	default: 1,
	min: 0,
	max: 1,
	step: 0.01,
};

describe("display-space ranges", () => {
	test("range is converted to stored space", () => {
		expect(getParamNumericRange({ param: percentDisplay })).toEqual({
			min: 0,
			max: 1,
			step: 0.01,
		});
	});

	test("stored values keep their 0..1 meaning", () => {
		expect(coerceParamValue({ param: percentDisplay, value: 0.5 })).toBe(0.5);
		expect(
			coerceParamValue({ param: percentDisplay, value: 0.567 }),
		).toBeCloseTo(0.57, 9);
		expect(coerceParamValue({ param: percentDisplay, value: 1.7 })).toBe(1);
		expect(coerceParamValue({ param: percentDisplay, value: -0.2 })).toBe(0);
	});

	test("params without a multiplier behave as before", () => {
		expect(coerceParamValue({ param: plain, value: 0.567 })).toBeCloseTo(
			0.57,
			9,
		);
		expect(coerceParamValue({ param: plain, value: 2 })).toBe(1);
	});
});
