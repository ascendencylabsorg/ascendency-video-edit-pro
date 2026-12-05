import { describe, expect, test } from "bun:test";
import { effectsRegistry, registerDefaultEffects } from "@/effects";
import type {
	NumberParamDefinition,
	ParamValues,
	SelectParamDefinition,
} from "@/params";
import {
	buildMirrorPasses,
	buildPixelatePasses,
	buildRgbSplitPasses,
	mirrorEffectDefinition,
	pixelateEffectDefinition,
	rgbSplitEffectDefinition,
	STYLISE_SHADER,
} from "../definitions/stylise";

const mirrorPassesFor = ({ params }: { params: ParamValues }) =>
	buildMirrorPasses({ effectParams: params });

const pixelatePassesFor = ({ params }: { params: ParamValues }) =>
	buildPixelatePasses({ effectParams: params });

const rgbSplitPassesFor = ({ params }: { params: ParamValues }) =>
	buildRgbSplitPasses({ effectParams: params });

describe("buildMirrorPasses", () => {
	test("defaults to a horizontal mirror", () => {
		const passes = mirrorPassesFor({ params: {} });
		expect(passes).toHaveLength(1);
		expect(passes[0].shader).toBe(STYLISE_SHADER);
		expect(passes[0].uniforms.u_stylise).toEqual([0, 0, 0, 0]);
	});

	test("vertical mirror sets the direction lane", () => {
		const passes = mirrorPassesFor({ params: { direction: "vertical" } });
		expect(passes).toHaveLength(1);
		expect(passes[0].uniforms.u_stylise).toEqual([0, 0, 1, 0]);
	});
});

describe("buildPixelatePasses", () => {
	test("defaults to a 30 percent block size", () => {
		const passes = pixelatePassesFor({ params: {} });
		expect(passes).toHaveLength(1);
		expect(passes[0].shader).toBe(STYLISE_SHADER);
		expect(passes[0].uniforms.u_stylise).toEqual([1, 0.3, 0, 0]);
	});

	test("size 0 produces no pass", () => {
		expect(pixelatePassesFor({ params: { size: 0 } })).toEqual([]);
	});

	test("clamps the block size to the top of the range", () => {
		const passes = pixelatePassesFor({ params: { size: 250 } });
		expect(passes).toHaveLength(1);
		expect(passes[0].uniforms.u_stylise).toEqual([1, 1, 0, 0]);
	});
});

describe("buildRgbSplitPasses", () => {
	test("defaults to a 30 percent split", () => {
		const passes = rgbSplitPassesFor({ params: {} });
		expect(passes).toHaveLength(1);
		expect(passes[0].shader).toBe(STYLISE_SHADER);
		expect(passes[0].uniforms.u_stylise).toEqual([2, 0.3, 0, 0]);
	});

	test("clamps the split to the top of the range", () => {
		const passes = rgbSplitPassesFor({ params: { amount: 250 } });
		expect(passes).toHaveLength(1);
		expect(passes[0].uniforms.u_stylise).toEqual([2, 1, 0, 0]);
	});

	test("non-finite amount produces no pass", () => {
		expect(rgbSplitPassesFor({ params: { amount: Number.NaN } })).toEqual([]);
	});
});

describe("styliseEffectDefinitions", () => {
	test("register the three stylise types", () => {
		registerDefaultEffects();
		for (const type of ["mirror", "pixelate", "rgb-split"]) {
			expect(effectsRegistry.has(type)).toBe(true);
		}
	});

	test("mirror exposes the direction choice", () => {
		expect(mirrorEffectDefinition.type).toBe("mirror");
		expect(mirrorEffectDefinition.name).toBe("Mirror");
		expect(mirrorEffectDefinition.params).toHaveLength(1);
		const [param] = mirrorEffectDefinition.params.filter(
			(candidate): candidate is SelectParamDefinition =>
				candidate.type === "select",
		);
		expect(param.key).toBe("direction");
		expect(param.label).toBe("Direction");
		expect(param.default).toBe("horizontal");
		expect(param.options).toEqual([
			{ value: "horizontal", label: "Horizontal" },
			{ value: "vertical", label: "Vertical" },
		]);
	});

	test("pixelate and rgb split expose one 0-100 slider", () => {
		expect(pixelateEffectDefinition.type).toBe("pixelate");
		expect(pixelateEffectDefinition.name).toBe("Pixelate");
		expect(rgbSplitEffectDefinition.type).toBe("rgb-split");
		expect(rgbSplitEffectDefinition.name).toBe("RGB split");

		const [size] = pixelateEffectDefinition.params.filter(
			(candidate): candidate is NumberParamDefinition =>
				candidate.type === "number",
		);
		expect(size.key).toBe("size");
		expect(size.label).toBe("Size");
		expect(size.default).toBe(30);
		expect(size.min).toBe(0);
		expect(size.max).toBe(100);
		expect(size.step).toBe(1);

		const [amount] = rgbSplitEffectDefinition.params.filter(
			(candidate): candidate is NumberParamDefinition =>
				candidate.type === "number",
		);
		expect(amount.key).toBe("amount");
		expect(amount.label).toBe("Amount");
		expect(amount.default).toBe(30);
		expect(amount.min).toBe(0);
		expect(amount.max).toBe(100);
		expect(amount.step).toBe(1);
	});
});
