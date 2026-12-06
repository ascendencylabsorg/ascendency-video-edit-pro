import { describe, expect, test } from "bun:test";
import { effectsRegistry, registerDefaultEffects } from "@/effects";
import { buildEffectElement } from "@/timeline/element-utils";
import { DEFAULT_NEW_ELEMENT_DURATION } from "@/timeline/creation";
import { mediaTime, ZERO_MEDIA_TIME } from "@/wasm";
import { ADJUSTMENT_TYPES, adjustmentDefinitions } from "../adjustments";

registerDefaultEffects();

describe("adjustmentDefinitions", () => {
	test("returns the three adjustment effects in CapCut order", () => {
		const definitions = adjustmentDefinitions();

		expect([...ADJUSTMENT_TYPES]).toEqual(["colour-adjust", "curves", "hsl"]);
		expect(definitions).toHaveLength(3);
		expect(definitions.map((definition) => definition.type)).toEqual([
			"colour-adjust",
			"curves",
			"hsl",
		]);
	});

	test("returns the registered effect definitions themselves", () => {
		const definitions = adjustmentDefinitions();

		expect(definitions[0]).toBe(effectsRegistry.get("colour-adjust"));
		expect(definitions[1]).toBe(effectsRegistry.get("curves"));
		expect(definitions[2]).toBe(effectsRegistry.get("hsl"));
	});
});

describe("buildEffectElement for colour-adjust", () => {
	test("builds an effect clip carrying the colour-adjust effect type", () => {
		const startTime = mediaTime({ ticks: 480 });
		const element = buildEffectElement({
			effectType: "colour-adjust",
			startTime,
		});

		expect(element.type).toBe("effect");
		expect(element.effectType).toBe("colour-adjust");
		expect(element.name).toBe("Colour-adjust");
		expect(element.startTime).toBe(startTime);
		expect(element.duration).toBe(DEFAULT_NEW_ELEMENT_DURATION);
		expect(element.trimStart).toBe(ZERO_MEDIA_TIME);
		expect(element.trimEnd).toBe(ZERO_MEDIA_TIME);
	});

	test("starts neutral, so the adjustment changes nothing until it is graded", () => {
		const element = buildEffectElement({
			effectType: "colour-adjust",
			startTime: ZERO_MEDIA_TIME,
		});

		expect(Object.keys(element.params).sort()).toEqual(
			[
				"brightness",
				"contrast",
				"highlight",
				"hue",
				"saturation",
				"shadow",
				"shine",
				"temperature",
			].sort(),
		);
		for (const value of Object.values(element.params)) {
			expect(value).toBe(0);
		}
	});
});
