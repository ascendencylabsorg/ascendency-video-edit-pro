import { describe, expect, test } from "bun:test";
import type { NumberParamDefinition, ParamValues } from "@/params";
import {
	buildColourAdjustPasses,
	COLOUR_ADJUST_KEYS,
	COLOUR_ADJUST_SHADER,
	colourAdjustEffectDefinition,
} from "../definitions/colour-adjust";

const passesFor = ({ params }: { params: ParamValues }) =>
	buildColourAdjustPasses({ effectParams: params });

describe("buildColourAdjustPasses", () => {
	test("defaults produce no pass", () => {
		expect(passesFor({ params: {} })).toEqual([]);
		expect(
			passesFor({
				params: { saturation: 0, temperature: 0, brightness: 0, shadow: 0 },
			}),
		).toEqual([]);
	});

	test("brightness alone fills the first slot of u_adjust_a", () => {
		const passes = passesFor({ params: { brightness: 25 } });
		expect(passes).toHaveLength(1);
		expect(passes[0].shader).toBe(COLOUR_ADJUST_SHADER);
		expect(passes[0].uniforms.u_adjust_a).toEqual([0.5, 0, 0, 0]);
		expect(passes[0].uniforms.u_adjust_b).toEqual([0, 0, 0, 0]);
	});

	test("shadow and hue land in b in shader order", () => {
		const passes = passesFor({ params: { shadow: -50, hue: 50 } });
		expect(passes).toHaveLength(1);
		expect(passes[0].uniforms.u_adjust_a).toEqual([0, 0, 0, 0]);
		expect(passes[0].uniforms.u_adjust_b).toEqual([-1, 0, 0, 1]);
	});

	test("out-of-range values clamp to -1..1", () => {
		const passes = passesFor({ params: { contrast: 99, saturation: -120 } });
		expect(passes[0].uniforms.u_adjust_a).toEqual([0, 1, 0, 0]);
		expect(passes[0].uniforms.u_adjust_b).toEqual([0, -1, 0, 0]);
	});

	test("non-finite values fall back to neutral", () => {
		const passes = passesFor({
			params: { shine: Number.NaN, highlight: Number.POSITIVE_INFINITY },
		});
		expect(passes).toEqual([]);
	});
});

describe("colourAdjustEffectDefinition", () => {
	test("exposes the eight CapCut sliders in order", () => {
		expect(colourAdjustEffectDefinition.type).toBe("colour-adjust");
		expect(
			colourAdjustEffectDefinition.params.map((param) => param.key),
		).toEqual([...COLOUR_ADJUST_KEYS]);
		expect(COLOUR_ADJUST_KEYS).toEqual([
			"saturation",
			"temperature",
			"hue",
			"brightness",
			"contrast",
			"shine",
			"highlight",
			"shadow",
		]);
	});

	test("every slider is a -50..50 integer number defaulting to 0", () => {
		const sliders = colourAdjustEffectDefinition.params.filter(
			(param): param is NumberParamDefinition => param.type === "number",
		);
		expect(colourAdjustEffectDefinition.params).toHaveLength(8);
		expect(sliders).toHaveLength(8);
		for (const param of sliders) {
			expect(param.default).toBe(0);
			expect(param.min).toBe(-50);
			expect(param.max).toBe(50);
			expect(param.step).toBe(1);
			expect(param.label.length).toBeGreaterThan(0);
		}
	});
});
