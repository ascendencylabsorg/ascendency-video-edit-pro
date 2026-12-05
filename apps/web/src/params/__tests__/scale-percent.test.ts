import { describe, expect, test } from "bun:test";
import { coerceParamValue, getParamNumericRange } from "@/params";
import { elementParamRegistry } from "@/params/registry";
import { DEFAULTS } from "@/timeline/defaults";

const visualParams = elementParamRegistry.get("video");
const scaleX = visualParams.find((param) => param.key === "transform.scaleX");
const scaleY = visualParams.find((param) => param.key === "transform.scaleY");

describe("transform scale percent params", () => {
	test("display 1..x as percent while storing the multiplier", () => {
		expect(scaleX).toBeDefined();
		expect(scaleY).toBeDefined();
		expect(scaleX?.type).toBe("number");
		expect(scaleY?.type).toBe("number");
		expect(scaleX?.default).toBe(DEFAULTS.element.transform.scaleX);
		expect(scaleY?.default).toBe(DEFAULTS.element.transform.scaleY);
		if (scaleX?.type !== "number") throw new Error("scaleX is not numeric");
		if (scaleY?.type !== "number") throw new Error("scaleY is not numeric");
		expect(scaleX.displayMultiplier).toBe(100);
		expect(scaleX.step).toBe(1);
		expect(scaleX.min).toBe(1);
		expect(scaleY.displayMultiplier).toBe(100);
		expect(scaleY.step).toBe(1);
		expect(scaleY.min).toBe(1);
	});

	test("reports the stored numeric range", () => {
		if (!scaleX) throw new Error("scaleX param is missing");
		if (scaleX?.type !== "number") throw new Error("scaleX is not numeric");
		expect(getParamNumericRange({ param: scaleX })).toEqual({
			min: 0.01,
			max: undefined,
			step: 0.01,
		});
	});

	test("coerces stored values in multiplier space", () => {
		if (!scaleX) throw new Error("scaleX param is missing");
		if (scaleX?.type !== "number") throw new Error("scaleX is not numeric");
		expect(coerceParamValue({ param: scaleX, value: 1.25 })).toBe(1.25);
		expect(coerceParamValue({ param: scaleX, value: 0.004 })).toBe(0.01);
		const snapped = coerceParamValue({ param: scaleX, value: 2.567 });
		if (typeof snapped !== "number") throw new Error("expected a number");
		expect(snapped).toBeCloseTo(2.57, 9);
	});
});
