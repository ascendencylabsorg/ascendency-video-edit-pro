import { describe, expect, test } from "bun:test";
import {
	EXPORT_FORMAT_VALUES,
	getExportFileExtension,
} from "..";
import { EXPORT_MIME_TYPES } from "../mime-types";
import {
	canFallBackToOpus,
	preferredAudioCodecFor,
	videoCodecFor,
} from "../container";

describe("videoCodecFor", () => {
	test("uses avc for mp4", () => {
		expect(videoCodecFor({ format: "mp4" })).toBe("avc");
	});

	test("uses avc for mov", () => {
		expect(videoCodecFor({ format: "mov" })).toBe("avc");
	});

	test("uses vp9 for webm", () => {
		expect(videoCodecFor({ format: "webm" })).toBe("vp9");
	});
});

describe("preferredAudioCodecFor", () => {
	test("uses aac for mp4", () => {
		expect(preferredAudioCodecFor({ format: "mp4" })).toBe("aac");
	});

	test("uses aac for mov", () => {
		expect(preferredAudioCodecFor({ format: "mov" })).toBe("aac");
	});

	test("uses opus for webm", () => {
		expect(preferredAudioCodecFor({ format: "webm" })).toBe("opus");
	});
});

describe("canFallBackToOpus", () => {
	test("allows the opus fallback for mp4", () => {
		expect(canFallBackToOpus({ format: "mp4" })).toBe(true);
	});

	test("allows the opus fallback for webm", () => {
		expect(canFallBackToOpus({ format: "webm" })).toBe(true);
	});

	test("does not allow the opus fallback for mov", () => {
		expect(canFallBackToOpus({ format: "mov" })).toBe(false);
	});
});

describe("mov container metadata", () => {
	test("returns the .mov file extension", () => {
		expect(getExportFileExtension({ format: "mov" })).toBe(".mov");
	});

	test("maps mov to the QuickTime mime type", () => {
		expect(EXPORT_MIME_TYPES.mov).toBe("video/quicktime");
	});

	test("lists the formats in order", () => {
		expect(EXPORT_FORMAT_VALUES).toEqual(["mp4", "mov", "webm"]);
	});
});
