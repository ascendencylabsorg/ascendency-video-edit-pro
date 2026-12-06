import { describe, expect, test } from "bun:test";
import { bookmarksCsv, parseBookmarksCsv } from "../csv";

const HEADER = "time_seconds,timecode,note,color";

const csvWithHeader = [
	HEADER,
	'1.500,0:01,"Cut here, please",',
	'12.000,0:12,"He said ""no""",#ff0000',
	"abc,0:00,bad,",
].join("\n");

describe("parseBookmarksCsv", () => {
	test("reads the header and every good row, counting the bad one", () => {
		const { bookmarks, skipped } = parseBookmarksCsv({
			text: `${csvWithHeader}\n`,
		});

		expect(bookmarks).toEqual([
			{ time: 180_000, note: "Cut here, please" },
			{ time: 1_440_000, note: 'He said "no"', color: "#ff0000" },
		]);
		expect(skipped).toBe(1);
	});

	test("reads the same rows without a header line", () => {
		const { bookmarks, skipped } = parseBookmarksCsv({
			text: `${csvWithHeader.split("\n").slice(1).join("\n")}\n`,
		});

		expect(bookmarks).toEqual([
			{ time: 180_000, note: "Cut here, please" },
			{ time: 1_440_000, note: 'He said "no"', color: "#ff0000" },
		]);
		expect(skipped).toBe(1);
	});

	test("round trips what bookmarksCsv writes, newlines and all", () => {
		const bookmarks = [{ time: 240_000, note: "a\nb" }, { time: 0 }];

		const parsed = parseBookmarksCsv({ text: bookmarksCsv({ bookmarks }) });

		expect(parsed.bookmarks.map((bookmark) => bookmark.time)).toEqual([
			0, 240_000,
		]);
		expect(parsed.bookmarks[1]?.note).toBe("a\nb");
		expect(parsed.skipped).toBe(0);
	});

	test("skips a negative time and leaves an empty note and colour out", () => {
		const { bookmarks, skipped } = parseBookmarksCsv({
			text: ['-1.000,0:00,"Late",', "0.000,00:00,,"].join("\n"),
		});

		expect(bookmarks).toEqual([{ time: 0 }]);
		expect(skipped).toBe(1);
	});
});
