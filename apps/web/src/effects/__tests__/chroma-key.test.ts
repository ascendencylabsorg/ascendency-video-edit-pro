import { describe, expect, test } from "bun:test";
import { effectsRegistry, registerDefaultEffects } from "@/effects";
import type { ColorParamDefinition, ParamValues } from "@/params";
import {
	buildChromaKeyPasses,
	CHROMA_KEY_SHADER,
	chromaKeyEffectDefinition,
} from "../definitions/chroma-key";

const passesFor = ({ params }: { params: ParamValues }) =>
	buildChromaKeyPasses({ effectParams: params });

describe("buildChromaKeyPasses", () => {
	test("defaults to a green key with 0.24 similarity", () => {
		const passes = passesFor({ params: {} });
		expect(passes).toHaveLength(1);
		expect(passes[0].shader).toBe(CHROMA_KEY_SHADER);
		expect(passes[0].uniforms.u_chroma_key).toEqual([0, 1, 0, 0.24]);
		expect(passes[0].uniforms.u_chroma_edge).toEqual([0.06, 0.5, 0, 0]);
	});

	test("parses a blue key color", () => {
		const passes = passesFor({ params: { keyColor: "#0000FF" } });
		expect(passes[0].uniforms.u_chroma_key).toEqual([0, 0, 1, 0.24]);
	});

	test("ignores the alpha of an eight-digit color", () => {
		const passes = passesFor({ params: { keyColor: "#FF000080" } });
		expect(passes[0].uniforms.u_chroma_key).toEqual([1, 0, 0, 0.24]);
	});

	test("falls back to green for an invalid color", () => {
		const passes = passesFor({ params: { keyColor: "blue" } });
		expect(passes[0].uniforms.u_chroma_key).toEqual([0, 1, 0, 0.24]);
	});

	test("clamps strength to the top of the range", () => {
		const passes = passesFor({ params: { strength: 250 } });
		expect(passes[0].uniforms.u_chroma_key).toEqual([0, 1, 0, 0.6]);
	});

	test("maps the softness and spill sliders onto the edge uniform", () => {
		const passes = passesFor({ params: { softness: 50, spill: 100 } });
		expect(passes[0].uniforms.u_chroma_edge).toEqual([0.3, 1, 0, 0]);
	});

	test("non-finite sliders fall back to their defaults", () => {
		const passes = passesFor({
			params: {
				strength: Number.NaN,
				softness: Number.NaN,
				spill: Number.NaN,
			},
		});
		expect(passes[0].uniforms.u_chroma_key).toEqual([0, 1, 0, 0.24]);
		expect(passes[0].uniforms.u_chroma_edge).toEqual([0.06, 0.5, 0, 0]);
	});
});

describe("chromaKeyEffectDefinition", () => {
	test("registers the chroma key type", () => {
		registerDefaultEffects();
		expect(effectsRegistry.has("chroma-key")).toBe(true);
	});

	test("exposes a color key and three sliders", () => {
		expect(chromaKeyEffectDefinition.type).toBe("chroma-key");
		expect(chromaKeyEffectDefinition.name).toBe("Chroma key");
		expect(chromaKeyEffectDefinition.params).toHaveLength(4);

		const [keyColor] = chromaKeyEffectDefinition.params.filter(
			(candidate): candidate is ColorParamDefinition =>
				candidate.type === "color",
		);
		expect(keyColor.key).toBe("keyColor");
		expect(keyColor.default).toBe("#00FF00");

		const defaults = chromaKeyEffectDefinition.params
			.filter((candidate) => candidate.type === "number")
			.map((candidate) => candidate.key);
		expect(defaults).toEqual(["strength", "softness", "spill"]);
	});
});
