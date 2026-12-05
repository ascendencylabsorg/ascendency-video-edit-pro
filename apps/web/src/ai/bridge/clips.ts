/**
 * The main track's clips as an agent reads them: in timeline order, with tick times
 * converted to seconds. Pure and dependency-free so the bridge can answer the
 * read-only list_clips tool without touching the editor.
 */
const TICKS_PER_SECOND = 120_000;

function toSeconds({ ticks }: { ticks: number }): number {
	return Math.round((ticks / TICKS_PER_SECOND) * 1000) / 1000;
}

export function clipsForAgent({
	elements,
}: {
	elements: readonly {
		id: string;
		type: string;
		startTime: number;
		duration: number;
	}[];
}): {
	id: string;
	type: string;
	startSeconds: number;
	durationSeconds: number;
}[] {
	return [...elements]
		.sort((a, b) => a.startTime - b.startTime)
		.map((element) => ({
			id: element.id,
			type: element.type,
			startSeconds: toSeconds({ ticks: element.startTime }),
			durationSeconds: toSeconds({ ticks: element.duration }),
		}));
}
