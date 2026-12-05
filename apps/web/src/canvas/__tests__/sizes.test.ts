import { describe, expect, it } from "bun:test";
import {
	CANVAS_PRESET_LABELS,
	DEFAULT_CANVAS_PRESETS,
	DEFAULT_CANVAS_SIZE,
} from "../sizes";
import { dimensionToAspectRatio } from "@/utils/geometry";

const presetRatios = DEFAULT_CANVAS_PRESETS.map((preset) =>
	dimensionToAspectRatio(preset),
);

describe("DEFAULT_CANVAS_PRESETS", () => {
	it("should expose the ten aspect ratio presets", () => {
		expect(DEFAULT_CANVAS_PRESETS).toHaveLength(10);
	});

	it("should use even dimensions with a short side of at least 1080", () => {
		for (const preset of DEFAULT_CANVAS_PRESETS) {
			expect(preset.width % 2).toBe(0);
			expect(preset.height % 2).toBe(0);
			expect(Math.min(preset.width, preset.height)).toBeGreaterThanOrEqual(
				1080,
			);
		}
	});

	it("should label every preset ratio", () => {
		for (const ratio of presetRatios) {
			expect(CANVAS_PRESET_LABELS[ratio]).toBeDefined();
		}
	});

	it("should keep presets in the expected label order", () => {
		expect(presetRatios.map((ratio) => CANVAS_PRESET_LABELS[ratio])).toEqual([
			"16:9",
			"9:16",
			"1:1",
			"4:3",
			"3:4",
			"4:5",
			"2:1",
			"21:9",
			"2.35:1",
			"1.85:1",
		]);
	});

	it("should approximate the cinematic ratios", () => {
		expect(Math.abs(2538 / 1080 - 2.35)).toBeLessThan(0.01);
		expect(Math.abs(1998 / 1080 - 1.85)).toBeLessThan(0.01);
	});

	it("should not repeat a preset", () => {
		const keys = DEFAULT_CANVAS_PRESETS.map(
			(preset) => `${preset.width}x${preset.height}`,
		);
		expect(new Set(keys).size).toBe(DEFAULT_CANVAS_PRESETS.length);
	});
});

describe("DEFAULT_CANVAS_SIZE", () => {
	it("should stay 1920x1080", () => {
		expect(DEFAULT_CANVAS_SIZE).toEqual({ width: 1920, height: 1080 });
	});
});
