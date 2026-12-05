import { describe, expect, test } from "bun:test";
import {
	chaptersFileName,
	chaptersFromBookmarks,
	formatChapterTime,
} from "../chapters";

describe("chaptersFileName", () => {
	test("suffixes the project base with -chapters.txt", () => {
		expect(chaptersFileName({ base: "My Film" })).toBe("My Film-chapters.txt");
	});

	test("falls back to chapters.txt for an empty base", () => {
		expect(chaptersFileName({ base: "" })).toBe("chapters.txt");
	});
});

describe("formatChapterTime", () => {
	test("formats under an hour as MM:SS with two-digit minutes", () => {
		expect(formatChapterTime({ seconds: 0 })).toBe("00:00");
		expect(formatChapterTime({ seconds: 599 })).toBe("09:59");
	});

	test("floors fractional seconds", () => {
		expect(formatChapterTime({ seconds: 65.9 })).toBe("01:05");
	});

	test("formats an hour or more as H:MM:SS", () => {
		expect(formatChapterTime({ seconds: 3723 })).toBe("1:02:03");
	});
});

describe("chaptersFromBookmarks", () => {
	test("turns bookmarks into chapter lines in time order", () => {
		const chapters = chaptersFromBookmarks({
			bookmarks: [
				{ time: 0, note: "Hook" },
				{ time: 30, note: "Setup" },
				{ time: 95, note: "Demo" },
			],
			totalSeconds: 200,
		});

		expect(chapters.lines).toEqual(["00:00 Hook", "00:30 Setup", "01:35 Demo"]);
		expect(chapters.warnings).toEqual([]);
	});

	test("prepends an intro when the video does not start with a bookmark", () => {
		const chapters = chaptersFromBookmarks({
			bookmarks: [{ time: 20, note: "Setup" }],
			totalSeconds: 200,
		});

		expect(chapters.lines).toEqual(["00:00 Intro", "00:20 Setup"]);
	});

	test("numbers unnamed chapters by their final position", () => {
		const chapters = chaptersFromBookmarks({
			bookmarks: [
				{ time: 0, note: "" },
				{ time: 30, note: "   " },
				{ time: 60, note: "Wrap" },
			],
			totalSeconds: 100,
		});

		expect(chapters.lines).toEqual([
			"00:00 Chapter 1",
			"00:30 Chapter 2",
			"01:00 Wrap",
		]);
	});

	test("collapses bookmarks inside one second and drops ones past the end", () => {
		const chapters = chaptersFromBookmarks({
			bookmarks: [
				{ time: 0, note: "Hook" },
				{ time: 30.7, note: "Later" },
				{ time: 30.2, note: "Earlier" },
				{ time: 250, note: "Past the end" },
			],
			totalSeconds: 200,
		});

		expect(chapters.lines).toEqual(["00:00 Hook", "00:30 Earlier"]);
	});

	test("warns when there are too few chapters", () => {
		const chapters = chaptersFromBookmarks({
			bookmarks: [
				{ time: 0, note: "Hook" },
				{ time: 50, note: "Wrap" },
			],
			totalSeconds: 100,
		});

		expect(chapters.warnings).toEqual(["YouTube needs at least 3 chapters."]);
	});

	test("warns once when a chapter is shorter than ten seconds", () => {
		const chapters = chaptersFromBookmarks({
			bookmarks: [
				{ time: 0, note: "Hook" },
				{ time: 5, note: "Too soon" },
				{ time: 40, note: "Wrap" },
			],
			totalSeconds: 100,
		});

		expect(chapters.warnings).toEqual([
			"Each chapter must be at least 10 seconds long.",
		]);
	});

	test("asks for bookmarks when there are none", () => {
		const chapters = chaptersFromBookmarks({
			bookmarks: [],
			totalSeconds: 100,
		});

		expect(chapters.lines).toEqual([]);
		expect(chapters.warnings).toEqual(["Add bookmarks to make chapters."]);
	});
});
