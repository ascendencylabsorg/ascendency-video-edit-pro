import { describe, expect, test } from "bun:test";
import type { ParamValues } from "@/params";
import {
	buildCurvesPasses,
	CURVES_SHADER,
	curvesEffectDefinition,
} from "../definitions/curves";

const IDENTITY = [0, 0.25, 0.5, 0.75, 1];

const passesFor = ({ params }: { params: ParamValues }) =>
	buildCurvesPasses({ effectParams: params });

describe("buildCurvesPasses", () => {
	test("defaults produce no pass", () => {
		expect(passesFor({ params: {} })).toEqual([]);
		expect(passesFor({ params: { preset: "none" } })).toEqual([]);
	});

	test("lighten preset maps onto the master curve only", () => {
		const passes = passesFor({ params: { preset: "lighten" } });
		expect(passes).toHaveLength(1);
		expect(passes[0].shader).toBe(CURVES_SHADER);
		expect(passes[0].uniforms.u_master).toEqual([0, 0.35, 0.6, 0.85, 1]);
		expect(passes[0].uniforms.u_red).toEqual(IDENTITY);
		expect(passes[0].uniforms.u_green).toEqual(IDENTITY);
		expect(passes[0].uniforms.u_blue).toEqual(IDENTITY);
	});

	test("midtone offset lifts the master midpoint", () => {
		const passes = passesFor({ params: { preset: "none", midtones: 50 } });
		expect(passes).toHaveLength(1);
		expect(passes[0].uniforms.u_master).toEqual([0, 0.25, 0.75, 0.75, 1]);
	});

	test("red offset moves the red curve midpoint and shoulders", () => {
		const passes = passesFor({ params: { red: 20 } });
		expect(passes[0].uniforms.u_red).toEqual([0, 0.3, 0.6, 0.8, 1]);
		expect(passes[0].uniforms.u_green).toEqual(IDENTITY);
		expect(passes[0].uniforms.u_blue).toEqual(IDENTITY);
	});

	test("unknown preset falls back to none", () => {
		expect(passesFor({ params: { preset: "bogus" } })).toEqual([]);
	});
});

describe("curvesEffectDefinition", () => {
	test("exposes 7 params in order", () => {
		expect(curvesEffectDefinition.type).toBe("curves");
		expect(curvesEffectDefinition.params.map((param) => param.key)).toEqual([
			"preset",
			"shadows",
			"midtones",
			"highlights",
			"red",
			"green",
			"blue",
		]);
	});
});
