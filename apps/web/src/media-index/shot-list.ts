const TICKS_PER_SECOND = 120_000;
const TENTHS_PER_SECOND = TICKS_PER_SECOND / 10;

export interface ShotRow {
	index: number;
	start: number;
	end: number;
	label: string;
}

/** Formats timeline ticks as "M:SS.s" with one decimal. */
function fmt({ ticks }: { ticks: number }): string {
	const tenths = Math.round(ticks / TENTHS_PER_SECOND);
	const minutes = Math.floor(tenths / 600);
	const seconds = (tenths % 600) / 10;
	return `${minutes}:${seconds.toFixed(1).padStart(4, "0")}`;
}

/**
 * One row per shot between a clip's boundaries and the cuts inside it.
 * Cuts outside (clipStart, clipEnd) are dropped, duplicates collapse and the
 * rest are sorted. Start and end are timeline ticks; index is 1-based.
 */
export function shotRows({
	cutTicks,
	clipStart,
	clipEnd,
}: {
	cutTicks: number[];
	clipStart: number;
	clipEnd: number;
}): ShotRow[] {
	if (clipEnd <= clipStart) return [];

	const cuts = Array.from(
		new Set(cutTicks.filter((tick) => tick > clipStart && tick < clipEnd)),
	).sort((a, b) => a - b);
	const boundaries = [clipStart, ...cuts, clipEnd];

	const rows: ShotRow[] = [];
	for (let i = 0; i < boundaries.length - 1; i++) {
		const index = i + 1;
		const start = boundaries[i];
		const end = boundaries[i + 1];
		rows.push({
			index,
			start,
			end,
			label: `Shot ${index} · ${fmt({ ticks: start })}–${fmt({ ticks: end })}`,
		});
	}

	return rows;
}

/** One labelled line per shot, for pasting into notes and briefs. */
export function shotListText({ rows }: { rows: ShotRow[] }): string {
	return rows.map((row) => row.label).join("\n");
}

/** Download name for the shot list, e.g. "Interview-shots.txt". */
export function shotListFileName({ base }: { base: string }): string {
	return base === "" ? "shots.txt" : `${base}-shots.txt`;
}
