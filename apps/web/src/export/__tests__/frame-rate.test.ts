import { describe, expect, test } from "bun:test";
import {
	EXPORT_FRAME_RATE_LABELS,
	EXPORT_FRAME_RATE_VALUES,
	exportFrameRateFor,
	isExportFrameRateChoice,
} from "../frame-rate";

describe("exportFrameRateFor", () => {
	test("returns the project frame rate object unchanged for the project choice", () => {
		const projectFps = { numerator: 30000, denominator: 1001 };

		expect(exportFrameRateFor({ choice: "project", projectFps })).toBe(
			projectFps,
		);
	});

	test("returns a whole-number frame rate for the 24 fps choice", () => {
		expect(
			exportFrameRateFor({
				choice: "24",
				projectFps: { numerator: 30, denominator: 1 },
			}),
		).toEqual({ numerator: 24, denominator: 1 });
	});

	test("returns a whole-number frame rate for the 60 fps choice", () => {
		expect(
			exportFrameRateFor({
				choice: "60",
				projectFps: { numerator: 30, denominator: 1 },
			}),
		).toEqual({ numerator: 60, denominator: 1 });
	});
});

describe("ExportFrameRateChoice values", () => {
	test("lists the six frame rate choices in order", () => {
		expect(EXPORT_FRAME_RATE_VALUES).toEqual([
			"project",
			"24",
			"25",
			"30",
			"50",
			"60",
		]);
	});

	test("every frame rate choice has a label", () => {
		for (const choice of EXPORT_FRAME_RATE_VALUES) {
			expect(EXPORT_FRAME_RATE_LABELS[choice].length).toBeGreaterThan(0);
		}
	});

	test("isExportFrameRateChoice accepts known values and rejects unknown ones", () => {
		expect(isExportFrameRateChoice("30")).toBe(true);
		expect(isExportFrameRateChoice("29")).toBe(false);
	});
});
