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

/** Comments read from one file; anything past this is reported as skipped. */
const MAX_BOOKMARKS_PER_FILE = 500;

/**
 * CSV text split into rows of fields, the way spreadsheet tools write it:
 * fields may be quoted, a quote inside a quoted field is doubled, and a comma
 * or a line break inside quotes belongs to the field.
 */
function parseCsvRows({ text }: { text: string }): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let field = "";
	let inQuotes = false;
	let index = 0;

	while (index < text.length) {
		const character = text[index];

		if (inQuotes) {
			if (character === '"') {
				if (text[index + 1] === '"') {
					field += '"';
					index += 2;
					continue;
				}
				inQuotes = false;
				index += 1;
				continue;
			}
			field += character;
			index += 1;
			continue;
		}

		if (character === '"' && field.length === 0) {
			inQuotes = true;
			index += 1;
			continue;
		}
		if (character === ",") {
			row.push(field);
			field = "";
			index += 1;
			continue;
		}
		if (character === "\n" || character === "\r") {
			if (character === "\r" && text[index + 1] === "\n") {
				index += 1;
			}
			row.push(field);
			rows.push(row);
			row = [];
			field = "";
			index += 1;
			continue;
		}

		field += character;
		index += 1;
	}

	if (field.length > 0 || row.length > 0) {
		row.push(field);
		rows.push(row);
	}

	return rows;
}

/** The optional first line of the table this module writes. */
function isHeaderRow({ fields }: { fields: string[] }): boolean {
	const firstField = (fields[0] ?? "").trim().toLowerCase();
	return firstField === "time_seconds" || firstField === "time";
}

/**
 * Reads the table `bookmarksCsv` writes, and replies from other copies of the
 * review page: a header line is optional, an empty note or colour is dropped,
 * and a row whose time is not a number or is negative is counted as skipped.
 */
export function parseBookmarksCsv({ text }: { text: string }): {
	bookmarks: { time: number; note?: string; color?: string }[];
	skipped: number;
} {
	const rows = parseCsvRows({ text });
	const firstRow = rows[0];
	const dataRows =
		firstRow && isHeaderRow({ fields: firstRow }) ? rows.slice(1) : rows;

	const bookmarks: { time: number; note?: string; color?: string }[] = [];
	let skipped = 0;
	let read = 0;

	for (const fields of dataRows) {
		if (fields.every((field) => field.trim() === "")) {
			continue;
		}

		read += 1;
		if (read > MAX_BOOKMARKS_PER_FILE) {
			skipped += 1;
			continue;
		}

		const rawTime = (fields[0] ?? "").trim();
		const seconds = rawTime === "" ? Number.NaN : Number(rawTime);
		if (!Number.isFinite(seconds) || seconds < 0) {
			skipped += 1;
			continue;
		}

		const bookmark: { time: number; note?: string; color?: string } = {
			time: Math.round(seconds * TICKS_PER_SECOND),
		};
		const note = fields[2] ?? "";
		if (note !== "") {
			bookmark.note = note;
		}
		const color = (fields[3] ?? "").trim();
		if (color !== "") {
			bookmark.color = color;
		}
		bookmarks.push(bookmark);
	}

	bookmarks.sort((a, b) => a.time - b.time);
	return { bookmarks, skipped };
}

/** The download name for a bookmark table, always ending in -bookmarks.csv. */
export function bookmarksCsvFileName({ base }: { base: string }): string {
	return base.length === 0 ? "bookmarks.csv" : `${base}-bookmarks.csv`;
}
