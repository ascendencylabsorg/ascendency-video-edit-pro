import { describe, expect, test } from "bun:test";
import {
	applyTemperature,
	neutralTemperature,
	parseHexColour,
	TEMPERATURE_LIMIT,
	type RgbColour,
} from "@/colour/white-balance";

const encoded = ({ r, g, b }: RgbColour): RgbColour => ({
	r: r / 255,
	g: g / 255,
	b: b / 255,
});

/** The red-blue gap the temperature slider exists to close. */
const imbalance = ({ r, b }: RgbColour): number => Math.abs(r - b);

describe("applyTemperature", () => {
	test("temperature 0 is an exact identity", () => {
		const pixel = { r: 0.4, g: 0.6, b: 0.2 };
		expect(applyTemperature({ rgb: pixel, temperature: 0 })).toEqual(pixel);
	});

	test("positive warms (red up, blue down) and negative cools, green untouched", () => {
		const warm = applyTemperature({
			rgb: { r: 0.5, g: 0.5, b: 0.5 },
			temperature: TEMPERATURE_LIMIT,
		});
		expect(warm.r).toBeGreaterThan(warm.b);
		expect(warm.g).toBe(0.5);
		const cool = applyTemperature({
			rgb: { r: 0.5, g: 0.5, b: 0.5 },
			temperature: -TEMPERATURE_LIMIT,
		});
		expect(cool.b).toBeGreaterThan(cool.r);
		expect(cool.g).toBe(0.5);
	});

	test("the slider's own limits hold, so an out-of-range value cannot shift harder", () => {
		const pixel = { r: 0.5, g: 0.5, b: 0.5 };
		expect(
			applyTemperature({ rgb: pixel, temperature: TEMPERATURE_LIMIT * 10 }),
		).toEqual(applyTemperature({ rgb: pixel, temperature: TEMPERATURE_LIMIT }));
		expect(
			applyTemperature({ rgb: pixel, temperature: -TEMPERATURE_LIMIT * 10 }),
		).toEqual(
			applyTemperature({ rgb: pixel, temperature: -TEMPERATURE_LIMIT }),
		);
	});
});

describe("neutralTemperature", () => {
	test("a neutral grey needs no correction", () => {
		expect(neutralTemperature({ rgb: { r: 128, g: 128, b: 128 } })).toBe(0);
	});

	test("warm and cool samples are pushed in opposite directions and both get closer to neutral", () => {
		const warm = { r: 200, g: 150, b: 100 };
		const cool = { r: 100, g: 150, b: 200 };

		const warmTemperature = neutralTemperature({ rgb: warm });
		const coolTemperature = neutralTemperature({ rgb: cool });

		expect(
			imbalance(
				applyTemperature({ rgb: encoded(warm), temperature: warmTemperature }),
			),
		).toBeLessThan(
			imbalance(applyTemperature({ rgb: encoded(warm), temperature: 0 })),
		);
		expect(
			imbalance(
				applyTemperature({ rgb: encoded(cool), temperature: coolTemperature }),
			),
		).toBeLessThan(
			imbalance(applyTemperature({ rgb: encoded(cool), temperature: 0 })),
		);

		expect(warmTemperature).toBeLessThan(0);
		expect(coolTemperature).toBeGreaterThan(0);
		expect(Math.sign(warmTemperature)).toBe(-Math.sign(coolTemperature));
	});

	test("a mild cast is corrected exactly, without leaning on the slider's ends", () => {
		// A pixel that temperature alone can neutralise on a whole slider step.
		const pixel: RgbColour = { r: 0.54, g: 0.5, b: 0.46 };
		const temperature = neutralTemperature({ rgb: pixel });
		expect(
			imbalance(applyTemperature({ rgb: pixel, temperature })),
		).toBeLessThan(1e-9);
		expect(Math.abs(temperature)).toBeLessThan(TEMPERATURE_LIMIT);
	});

	test("always returns a whole slider value inside -100..100 for any 8-bit colour", () => {
		for (let r = 0; r <= 255; r += 17) {
			for (let b = 0; b <= 255; b += 17) {
				const temperature = neutralTemperature({ rgb: { r, g: 128, b } });
				expect(Number.isInteger(temperature)).toBe(true);
				expect(temperature).toBeGreaterThanOrEqual(-100);
				expect(temperature).toBeLessThanOrEqual(100);
			}
		}
	});

	test("an 8-bit sample and the same colour in 0..1 agree", () => {
		const eightBit = { r: 40, g: 90, b: 210 };
		expect(neutralTemperature({ rgb: eightBit })).toBe(
			neutralTemperature({ rgb: encoded(eightBit) }),
		);
	});

	test("8-bit samples that sit at or below 1 are still read as 8-bit", () => {
		const eightBit = { r: 1, g: 0, b: 1 };
		expect(neutralTemperature({ rgb: eightBit })).toBe(
			neutralTemperature({ rgb: encoded(eightBit) }),
		);
		expect(neutralTemperature({ rgb: { r: 0, g: 0, b: 0 } })).toBe(0);
	});
});

describe("parseHexColour", () => {
	test("reads six hex digits into 8-bit channels", () => {
		expect(parseHexColour({ hex: "#ff8000" })).toEqual({
			r: 255,
			g: 128,
			b: 0,
		});
	});

	test("rejects anything that is not #RRGGBB", () => {
		for (const hex of ["", "#", "ff8000", "#ff800", "#ff80000", "#gggggg"]) {
			expect(parseHexColour({ hex })).toBeNull();
		}
	});

	test("tolerates surrounding whitespace from a pasted or picked value", () => {
		expect(parseHexColour({ hex: " #ff8000 " })).toEqual({
			r: 255,
			g: 128,
			b: 0,
		});
	});

	test("feeds a parsed pick straight into the temperature solver", () => {
		const rgb = parseHexColour({ hex: "#c89664" });
		expect(rgb).not.toBeNull();
		if (!rgb) return;
		expect(neutralTemperature({ rgb })).toBeLessThan(0);
	});
});
