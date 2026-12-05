import { describe, expect, test } from "bun:test";
import { effectsRegistry, registerDefaultEffects } from "@/effects";
import type {
	NumberParamDefinition,
	ParamValues,
	SelectParamDefinition,
} from "@/params";
import {
	buildInvertPasses,
	buildKaleidoscopePasses,
	buildMirrorPasses,
	buildPixelatePasses,
	buildPosterizePasses,
	buildRgbSplitPasses,
	buildThresholdPasses,
	invertEffectDefinition,
	kaleidoscopeEffectDefinition,
	mirrorEffectDefinition,
	pixelateEffectDefinition,
	posterizeEffectDefinition,
	rgbSplitEffectDefinition,
	STYLISE_SHADER,
	thresholdEffectDefinition,
} from "../definitions/stylise";

const mirrorPassesFor = ({ params }: { params: ParamValues }) =>
	buildMirrorPasses({ effectParams: params });

const pixelatePassesFor = ({ params }: { params: ParamValues }) =>
	buildPixelatePasses({ effectParams: params });

const rgbSplitPassesFor = ({ params }: { params: ParamValues }) =>
	buildRgbSplitPasses({ effectParams: params });

const posterizePassesFor = ({ params }: { params: ParamValues }) =>
	buildPosterizePasses({ effectParams: params });

const thresholdPassesFor = ({ params }: { params: ParamValues }) =>
	buildThresholdPasses({ effectParams: params });

const kaleidoscopePassesFor = ({ params }: { params: ParamValues }) =>
	buildKaleidoscopePasses({ effectParams: params });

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
	test("register the seven stylise types", () => {
		registerDefaultEffects();
		for (const type of [
			"mirror",
			"pixelate",
			"rgb-split",
			"invert",
			"posterize",
			"threshold",
			"kaleidoscope",
		]) {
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

describe("buildInvertPasses", () => {
	test("sends the invert mode of the stylise shader", () => {
		const passes = buildInvertPasses();
		expect(passes).toHaveLength(1);
		expect(passes[0].shader).toBe(STYLISE_SHADER);
		expect(passes[0].uniforms.u_stylise).toEqual([3, 0, 0, 0]);
	});
});

describe("buildPosterizePasses", () => {
	test("defaults to 4 levels", () => {
		const passes = posterizePassesFor({ params: {} });
		expect(passes).toHaveLength(1);
		expect(passes[0].shader).toBe(STYLISE_SHADER);
		expect(passes[0].uniforms.u_stylise).toEqual([4, 4, 0, 0]);
	});

	test("passes the chosen level count through", () => {
		const passes = posterizePassesFor({ params: { levels: 9 } });
		expect(passes[0].uniforms.u_stylise).toEqual([4, 9, 0, 0]);
	});

	test("clamps the level count to the 2-16 range", () => {
		expect(
			posterizePassesFor({ params: { levels: 1 } })[0].uniforms.u_stylise,
		).toEqual([4, 2, 0, 0]);
		expect(
			posterizePassesFor({ params: { levels: 40 } })[0].uniforms.u_stylise,
		).toEqual([4, 16, 0, 0]);
	});
});

describe("buildThresholdPasses", () => {
	test("defaults to a cutoff of 50", () => {
		const passes = thresholdPassesFor({ params: {} });
		expect(passes).toHaveLength(1);
		expect(passes[0].shader).toBe(STYLISE_SHADER);
		expect(passes[0].uniforms.u_stylise).toEqual([5, 50, 0, 0]);
	});

	test("passes the chosen cutoff through and clamps it", () => {
		expect(
			thresholdPassesFor({ params: { level: 20 } })[0].uniforms.u_stylise,
		).toEqual([5, 20, 0, 0]);
		expect(
			thresholdPassesFor({ params: { level: 250 } })[0].uniforms.u_stylise,
		).toEqual([5, 100, 0, 0]);
	});
});

describe("buildKaleidoscopePasses", () => {
	test("defaults to 6 segments", () => {
		const passes = kaleidoscopePassesFor({ params: {} });
		expect(passes).toHaveLength(1);
		expect(passes[0].shader).toBe(STYLISE_SHADER);
		expect(passes[0].uniforms.u_stylise).toEqual([6, 6, 0, 0]);
	});

	test("clamps the segment count to the 2-12 range", () => {
		expect(
			kaleidoscopePassesFor({ params: { segments: 1 } })[0].uniforms.u_stylise,
		).toEqual([6, 2, 0, 0]);
		expect(
			kaleidoscopePassesFor({ params: { segments: 99 } })[0].uniforms.u_stylise,
		).toEqual([6, 12, 0, 0]);
	});
});

describe("newStyliseEffectDefinitions", () => {
	test("invert takes no parameters", () => {
		expect(invertEffectDefinition.type).toBe("invert");
		expect(invertEffectDefinition.name).toBe("Invert");
		expect(invertEffectDefinition.params).toHaveLength(0);
		expect(invertEffectDefinition.keywords.length).toBeGreaterThan(0);
	});

	test("posterize exposes Levels 2-16 defaulting to 4", () => {
		expect(posterizeEffectDefinition.type).toBe("posterize");
		expect(posterizeEffectDefinition.name).toBe("Posterize");
		const [levels] = posterizeEffectDefinition.params.filter(
			(candidate): candidate is NumberParamDefinition =>
				candidate.type === "number",
		);
		expect(levels.key).toBe("levels");
		expect(levels.label).toBe("Levels");
		expect(levels.default).toBe(4);
		expect(levels.min).toBe(2);
		expect(levels.max).toBe(16);
		expect(levels.step).toBe(1);
	});

	test("threshold exposes Level 0-100 defaulting to 50", () => {
		expect(thresholdEffectDefinition.type).toBe("threshold");
		expect(thresholdEffectDefinition.name).toBe("Threshold");
		const [level] = thresholdEffectDefinition.params.filter(
			(candidate): candidate is NumberParamDefinition =>
				candidate.type === "number",
		);
		expect(level.key).toBe("level");
		expect(level.label).toBe("Level");
		expect(level.default).toBe(50);
		expect(level.min).toBe(0);
		expect(level.max).toBe(100);
		expect(level.step).toBe(1);
	});

	test("kaleidoscope exposes Segments 2-12 defaulting to 6", () => {
		expect(kaleidoscopeEffectDefinition.type).toBe("kaleidoscope");
		expect(kaleidoscopeEffectDefinition.name).toBe("Kaleidoscope");
		const [segments] = kaleidoscopeEffectDefinition.params.filter(
			(candidate): candidate is NumberParamDefinition =>
				candidate.type === "number",
		);
		expect(segments.key).toBe("segments");
		expect(segments.label).toBe("Segments");
		expect(segments.default).toBe(6);
		expect(segments.min).toBe(2);
		expect(segments.max).toBe(12);
		expect(segments.step).toBe(1);
	});
});
