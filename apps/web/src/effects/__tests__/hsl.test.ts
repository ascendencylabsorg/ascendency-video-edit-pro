import { describe, expect, test } from "bun:test";
import type { ParamValues } from "@/params";
import {
	buildHslPasses,
	HSL_BANDS,
	HSL_SHADER,
	hslEffectDefinition,
} from "../definitions/hsl";

const passesFor = ({ params }: { params: ParamValues }) =>
	buildHslPasses({ effectParams: params });

describe("buildHslPasses", () => {
	test("all zero bands produce no pass", () => {
		expect(passesFor({ params: {} })).toEqual([]);
	});

	test("maps the band sliders onto one hsl pass", () => {
		const passes = passesFor({
			params: { redSaturation: -100, blueHue: 50, greenLightness: 20 },
		});
		expect(passes).toHaveLength(1);
		expect(passes[0].shader).toBe(HSL_SHADER);
		expect(passes[0].uniforms.u_hue).toEqual([0, 0, 0, 0, 0, 0.5, 0, 0]);
		expect(passes[0].uniforms.u_sat).toEqual([-1, 0, 0, 0, 0, 0, 0, 0]);
		expect(passes[0].uniforms.u_light).toEqual([0, 0, 0, 0.2, 0, 0, 0, 0]);
	});

	test("non-numeric values are treated as zero", () => {
		const params: ParamValues = { redHue: "abc" };
		expect(passesFor({ params })).toEqual([]);
	});
});

describe("hslEffectDefinition", () => {
	test("exposes 24 params in band order", () => {
		expect(hslEffectDefinition.type).toBe("hsl");
		expect(hslEffectDefinition.params).toHaveLength(24);
		expect(
			hslEffectDefinition.params.slice(0, 3).map((param) => param.key),
		).toEqual(["redHue", "redSaturation", "redLightness"]);
		expect(hslEffectDefinition.params.at(-1)?.key).toBe("magentaLightness");
		expect(hslEffectDefinition.params[0].label).toBe("Red hue");
		expect(hslEffectDefinition.params.at(-1)?.label).toBe("Magenta lightness");
	});

	test("band names match the shader band order", () => {
		expect(HSL_BANDS).toEqual([
			"red",
			"orange",
			"yellow",
			"green",
			"cyan",
			"blue",
			"purple",
			"magenta",
		]);
	});
});
