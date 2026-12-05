import { describe, expect, test } from "bun:test";
import { coerceParamValue, getParamNumericRange } from "@/params";
import { elementParamRegistry } from "@/params/registry";
import { DEFAULTS } from "@/timeline/defaults";

const opacity = elementParamRegistry
	.get("video")
	.find((param) => param.key === "opacity");

describe("opacity percent param", () => {
	test("displays 0..100 while storing 0..1", () => {
		expect(opacity).toBeDefined();
		expect(opacity?.type).toBe("number");
		expect(opacity?.default).toBe(DEFAULTS.element.opacity);
		if (opacity?.type !== "number") throw new Error("opacity is not numeric");
		expect(opacity.displayMultiplier).toBe(100);
		expect(opacity.min).toBe(0);
		expect(opacity.max).toBe(100);
		expect(opacity.step).toBe(1);
	});

	test("coerces stored values in 0..1 space", () => {
		if (!opacity) throw new Error("opacity param is missing");
		expect(coerceParamValue({ param: opacity, value: 0.5 })).toBe(0.5);
		expect(coerceParamValue({ param: opacity, value: 0.333 })).toBe(0.33);
		expect(coerceParamValue({ param: opacity, value: 3 })).toBe(1);
		expect(coerceParamValue({ param: opacity, value: -1 })).toBe(0);
	});

	test("reports the stored numeric range", () => {
		if (!opacity) throw new Error("opacity param is missing");
		expect(getParamNumericRange({ param: opacity })).toEqual({
			min: 0,
			max: 1,
			step: 0.01,
		});
	});
});
