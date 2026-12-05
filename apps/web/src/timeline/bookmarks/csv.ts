import { formatChapterTime } from "./chapters";

const TICKS_PER_SECOND = 120_000;

export const BOOKMARKS_CSV_HEADER = "time_seconds,timecode,note,color";

/** Quotes a field when it holds a comma, a quote or a newline. */
function escapeCsvField({ value }: { value: string }): string {
	if (/[",\n\r]/.test(value)) {
		return `"${value.replace(/"/g, '""')}"`;
	}
	return value;
}

/** Bookmarks as a CSV table, one row each, oldest first. */
export function bookmarksCsv({
	bookmarks,
}: {
	bookmarks: readonly { time: number; note?: string; color?: string }[];
}): string {
	const rows = [...bookmarks]
		.sort((a, b) => a.time - b.time)
		.map((bookmark) => {
			const seconds = bookmark.time / TICKS_PER_SECOND;
			return [
				seconds.toFixed(3),
				formatChapterTime({ seconds }),
				bookmark.note ?? "",
				bookmark.color ?? "",
			]
				.map((field) => escapeCsvField({ value: field }))
				.join(",");
		});

	return [BOOKMARKS_CSV_HEADER, ...rows].join("\n") + "\n";
}

/** The download name for a bookmark table, always ending in -bookmarks.csv. */
export function bookmarksCsvFileName({ base }: { base: string }): string {
	return base.length === 0 ? "bookmarks.csv" : `${base}-bookmarks.csv`;
}
