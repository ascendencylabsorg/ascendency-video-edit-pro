/**
 * A one-call summary of the timeline as an agent reads it: how long it runs,
 * how many clips sit on the main track, how many of them carry a transition and
 * how many bookmarks the active scene has. Pure and dependency-free so the
 * bridge can answer the read-only get_timeline_summary tool without touching
 * the editor or the wasm engine.
 */
const TICKS_PER_SECOND = 120_000;

export function timelineSummaryForAgent({
	totalTicks,
	mainElements,
	bookmarkCount,
}: {
	totalTicks: number;
	mainElements: readonly { transitionOut?: unknown }[];
	bookmarkCount: number;
}): {
	durationSeconds: number;
	mainClipCount: number;
	transitionCount: number;
	bookmarkCount: number;
} {
	return {
		durationSeconds: Math.round((totalTicks / TICKS_PER_SECOND) * 1000) / 1000,
		mainClipCount: mainElements.length,
		transitionCount: mainElements.filter(
			(element) =>
				element.transitionOut !== undefined && element.transitionOut !== null,
		).length,
		bookmarkCount,
	};
}
