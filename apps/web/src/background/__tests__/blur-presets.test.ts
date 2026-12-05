import { describe, expect, test } from "bun:test";
import {
	BACKGROUND_BLUR_INTENSITY_PRESETS,
	DEFAULT_BACKGROUND_BLUR_INTENSITY,
} from "../blur";

describe("BACKGROUND_BLUR_INTENSITY_PRESETS", () => {
	test("offers four strengths in ascending order", () => {
		expect(BACKGROUND_BLUR_INTENSITY_PRESETS.map((preset) => preset.label)).toEqual([
			"Light",
			"Medium",
			"Strong",
			"Heavy",
		]);
	});

	test("intensity values strictly increase", () => {
		for (let index = 1; index < BACKGROUND_BLUR_INTENSITY_PRESETS.length; index++) {
			expect(BACKGROUND_BLUR_INTENSITY_PRESETS[index].value).toBeGreaterThan(
				BACKGROUND_BLUR_INTENSITY_PRESETS[index - 1].value,
			);
		}
	});

	test("default intensity stays unchanged", () => {
		expect(DEFAULT_BACKGROUND_BLUR_INTENSITY).toBe(10);
	});
});
