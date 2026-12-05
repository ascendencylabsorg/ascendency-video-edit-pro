import { describe, expect, test } from "bun:test";
import type { NumberParamDefinition, ParamValues } from "@/params";
import {
	buildDenoisePasses,
	DENOISE_SHADER,
	denoiseEffectDefinition,
} from "../definitions/denoise";

const passesFor = ({ params }: { params: ParamValues }) =>
	buildDenoisePasses({ effectParams: params });

describe("buildDenoisePasses", () => {
	test("defaults to half strength on one pass", () => {
		const passes = passesFor({ params: {} });
		expect(passes).toHaveLength(1);
		expect(passes[0].shader).toBe(DENOISE_SHADER);
		expect(passes[0].uniforms.u_denoise).toEqual([0.5, 0, 0, 0]);
	});

	test("strength 0 produces no pass", () => {
		expect(passesFor({ params: { strength: 0 } })).toEqual([]);
	});

	test("strength clamps to 1 at the top of the range", () => {
		const passes = passesFor({ params: { strength: 250 } });
		expect(passes).toHaveLength(1);
		expect(passes[0].uniforms.u_denoise).toEqual([1, 0, 0, 0]);
	});

	test("non-finite strength produces no pass", () => {
		expect(passesFor({ params: { strength: Number.NaN } })).toEqual([]);
	});
});

describe("denoiseEffectDefinition", () => {
	test("exposes only the Strength slider", () => {
		expect(denoiseEffectDefinition.type).toBe("denoise");
		expect(denoiseEffectDefinition.name).toBe("Reduce image noise");
		expect(denoiseEffectDefinition.params).toHaveLength(1);
		const sliders = denoiseEffectDefinition.params.filter(
			(param): param is NumberParamDefinition => param.type === "number",
		);
		const [param] = sliders;
		expect(param.key).toBe("strength");
		expect(param.label).toBe("Strength");
		expect(param.type).toBe("number");
		expect(param.default).toBe(50);
		expect(param.min).toBe(0);
		expect(param.max).toBe(100);
		expect(param.step).toBe(1);
	});
});
