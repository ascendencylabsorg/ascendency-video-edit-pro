import { describe, expect, test } from "bun:test";
import type { ParamValues } from "@/params";
import {
	buildFinishingPasses,
	FINISHING_SHADER,
	finishingEffectDefinition,
} from "../definitions/finishing";

const passesFor = ({ params }: { params: ParamValues }) =>
	buildFinishingPasses({ effectParams: params });

describe("buildFinishingPasses", () => {
	test("all zero amounts produce no pass", () => {
		expect(
			passesFor({ params: { sharpen: 0, vignette: 0, fade: 0, grain: 0 } }),
		).toEqual([]);
	});

	test("maps the four sliders onto one finishing pass", () => {
		const passes = passesFor({
			params: { sharpen: 50, vignette: -25, fade: 100, grain: 10 },
		});
		expect(passes).toHaveLength(1);
		expect(passes[0].shader).toBe(FINISHING_SHADER);
		expect(passes[0].uniforms.u_finish).toEqual([0.5, -0.5, 1, 0.1]);
	});

	test("missing values are treated as zero", () => {
		const passes = passesFor({ params: { sharpen: 50 } });
		expect(passes).toHaveLength(1);
		expect(passes[0].uniforms.u_finish).toEqual([0.5, 0, 0, 0]);
	});

	test("non-numeric values are treated as zero", () => {
		const params: ParamValues = {
			sharpen: "abc",
			vignette: "10",
			fade: "x",
			grain: "",
		};
		expect(passesFor({ params })).toEqual([]);
	});
});

describe("finishingEffectDefinition", () => {
	test("exposes four params in slider order", () => {
		expect(finishingEffectDefinition.type).toBe("finishing");
		expect(finishingEffectDefinition.params.map((param) => param.key)).toEqual([
			"sharpen",
			"vignette",
			"fade",
			"grain",
		]);
	});
});
