import { describe, expect, test } from "bun:test";
import { coverFileName, coverSize, isCoverImageType } from "../cover";

describe("coverFileName", () => {
	test("uses the project name", () => {
		expect(coverFileName({ projectName: "My film", extension: "jpg" })).toBe(
			"My film cover.jpg",
		);
	});

	test("falls back to timeline when the name is empty", () => {
		expect(coverFileName({ projectName: "", extension: "png" })).toBe(
			"timeline cover.png",
		);
	});
});

describe("coverSize", () => {
	test("scales a 4K frame down to 1920 wide", () => {
		expect(coverSize({ width: 3840, height: 2160 })).toEqual({
			width: 1920,
			height: 1080,
		});
	});

	test("leaves an already small portrait frame alone", () => {
		expect(coverSize({ width: 1080, height: 1920 })).toEqual({
			width: 1080,
			height: 1920,
		});
	});

	test("keeps a wide frame's aspect", () => {
		expect(coverSize({ width: 4000, height: 1000 })).toEqual({
			width: 1920,
			height: 480,
		});
	});

	test("never returns a zero dimension", () => {
		expect(coverSize({ width: 0, height: 0 })).toEqual({ width: 1, height: 1 });
	});
});

describe("isCoverImageType", () => {
	test("accepts jpeg, png and webp", () => {
		expect(isCoverImageType({ mimeType: "image/jpeg" })).toBe(true);
		expect(isCoverImageType({ mimeType: "image/png" })).toBe(true);
		expect(isCoverImageType({ mimeType: "image/webp" })).toBe(true);
	});

	test("rejects gif and svg", () => {
		expect(isCoverImageType({ mimeType: "image/gif" })).toBe(false);
		expect(isCoverImageType({ mimeType: "image/svg+xml" })).toBe(false);
	});
});
