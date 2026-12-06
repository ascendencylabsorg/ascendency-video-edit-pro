import { describe, expect, test } from "bun:test";
import {
	EXPORT_RESOLUTION_LABELS,
	EXPORT_RESOLUTION_VALUES,
	exportSizeFor,
	isExportResolution,
	type ExportResolution,
} from "../resolution";
import { DEFAULT_EXPORT_OPTIONS } from "../defaults";

const sizeFor = ({
	width,
	height,
	resolution,
}: {
	width: number;
	height: number;
	resolution: ExportResolution;
}): { width: number; height: number } =>
	exportSizeFor({ canvasSize: { width, height }, resolution });

describe("exportSizeFor", () => {
	test("returns the canvas size unchanged for the project resolution", () => {
		expect(
			sizeFor({ width: 2538, height: 1080, resolution: "project" }),
		).toEqual({ width: 2538, height: 1080 });
	});

	test("lands on exact 16:9 sizes for a 1920x1080 canvas", () => {
		expect(sizeFor({ width: 1920, height: 1080, resolution: "360p" })).toEqual({
			width: 640,
			height: 360,
		});
		expect(sizeFor({ width: 1920, height: 1080, resolution: "480p" })).toEqual({
			width: 854,
			height: 480,
		});
		expect(sizeFor({ width: 1920, height: 1080, resolution: "720p" })).toEqual({
			width: 1280,
			height: 720,
		});
		expect(sizeFor({ width: 1920, height: 1080, resolution: "2k" })).toEqual({
			width: 2560,
			height: 1440,
		});
		expect(sizeFor({ width: 1920, height: 1080, resolution: "4k" })).toEqual({
			width: 3840,
			height: 2160,
		});
	});

	test("scales by the short side for a portrait 1080x1920 canvas", () => {
		expect(sizeFor({ width: 1080, height: 1920, resolution: "360p" })).toEqual({
			width: 360,
			height: 640,
		});
		expect(sizeFor({ width: 1080, height: 1920, resolution: "720p" })).toEqual({
			width: 720,
			height: 1280,
		});
		expect(sizeFor({ width: 1080, height: 1920, resolution: "4k" })).toEqual({
			width: 2160,
			height: 3840,
		});
	});

	test("keeps a square canvas square at 1080p", () => {
		expect(sizeFor({ width: 1080, height: 1080, resolution: "1080p" })).toEqual(
			{
				width: 1080,
				height: 1080,
			},
		);
	});

	test("keeps a square canvas square at 480p", () => {
		expect(sizeFor({ width: 1080, height: 1080, resolution: "480p" })).toEqual({
			width: 480,
			height: 480,
		});
	});

	test("rounds an odd-sized scale to an even width near the target", () => {
		const size = sizeFor({ width: 2538, height: 1080, resolution: "720p" });
		expect(size.height).toBe(720);
		expect(size.width % 2).toBe(0);
		expect(Math.abs(size.width - 1692)).toBeLessThanOrEqual(2);
	});

	test("every output dimension is even", () => {
		const canvases = [
			{ width: 1920, height: 1080 },
			{ width: 1080, height: 1920 },
			{ width: 1080, height: 1080 },
			{ width: 2538, height: 1080 },
		];

		for (const canvasSize of canvases) {
			for (const resolution of EXPORT_RESOLUTION_VALUES) {
				const size = exportSizeFor({ canvasSize, resolution });
				expect(size.width % 2).toBe(0);
				expect(size.height % 2).toBe(0);
				expect(size.width).toBeGreaterThanOrEqual(2);
				expect(size.height).toBeGreaterThanOrEqual(2);
			}
		}
	});
});

describe("ExportResolution values", () => {
	test("the default export resolution is 1080p", () => {
		expect(DEFAULT_EXPORT_OPTIONS.resolution).toBe("1080p");
	});

	test("isExportResolution accepts known values and rejects unknown ones", () => {
		expect(isExportResolution("360p")).toBe(true);
		expect(isExportResolution("480p")).toBe(true);
		expect(isExportResolution("4k")).toBe(true);
		expect(isExportResolution("8k")).toBe(false);
	});

	test("every resolution value has a label", () => {
		for (const resolution of EXPORT_RESOLUTION_VALUES) {
			expect(EXPORT_RESOLUTION_LABELS[resolution].length).toBeGreaterThan(0);
		}
	});
});
