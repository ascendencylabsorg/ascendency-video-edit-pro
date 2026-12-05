import { describe, expect, test } from "bun:test";
import { BOOKMARKS_CSV_HEADER, bookmarksCsv, bookmarksCsvFileName } from "../csv";

describe("bookmarksCsvFileName", () => {
	test("suffixes the project base with -bookmarks.csv", () => {
		expect(bookmarksCsvFileName({ base: "My Film" })).toBe(
			"My Film-bookmarks.csv",
		);
	});

	test("falls back to bookmarks.csv for an empty base", () => {
		expect(bookmarksCsvFileName({ base: "" })).toBe("bookmarks.csv");
	});
});

describe("bookmarksCsv", () => {
	test("writes a header and one row per bookmark in time order", () => {
		const csv = bookmarksCsv({
			bookmarks: [
				{ time: 240_000, note: "Intro" },
				{ time: 0 },
			],
		});

		expect(csv).toBe(
			[
				BOOKMARKS_CSV_HEADER,
				"0.000,00:00,,",
				"2.000,00:02,Intro,",
				"",
			].join("\n"),
		);
	});

	test("quotes fields holding commas or quotes", () => {
		const csv = bookmarksCsv({
			bookmarks: [{ time: 0, note: 'Say "hi", ok' }],
		});

		expect(csv.split("\n")[1]).toBe('0.000,00:00,"Say ""hi"", ok",');
	});

	test("writes only the header for an empty list", () => {
		expect(bookmarksCsv({ bookmarks: [] })).toBe(`${BOOKMARKS_CSV_HEADER}\n`);
	});

	test("leaves the input order untouched", () => {
		const bookmarks = [{ time: 240_000, note: "Intro" }, { time: 0 }];
		bookmarksCsv({ bookmarks });

		expect(bookmarks.map((bookmark) => bookmark.time)).toEqual([240_000, 0]);
	});
});
