/**
 * Bookmarks as an agent reads them: sorted oldest first, with tick times converted to seconds on the timeline.
 * Pure and dependency-free so the bridge can answer the read-only list_bookmarks tool without touching the editor.
 */
export function bookmarksForAgent({
	bookmarks,
}: {
	bookmarks: readonly { time: number; note?: string; color?: string }[];
}): { seconds: number; note: string | null; color: string | null }[] {
	return [...bookmarks]
		.sort((a, b) => a.time - b.time)
		.map((bookmark) => ({
			seconds: Math.round((bookmark.time / 120_000) * 1000) / 1000,
			note: bookmark.note ?? null,
			color: bookmark.color ?? null,
		}));
}
