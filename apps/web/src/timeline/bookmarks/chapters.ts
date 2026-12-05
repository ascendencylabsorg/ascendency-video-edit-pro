/** YouTube drops chapter lists shorter than this. */
export const MIN_CHAPTERS = 3;

/** YouTube drops chapters shorter than this many seconds. */
export const MIN_CHAPTER_SECONDS = 10;

const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;

/** Whole seconds, never negative, as YouTube's chapter stamps are second-granular. */
function toWholeSeconds({ seconds }: { seconds: number }): number {
	if (!Number.isFinite(seconds) || seconds <= 0) return 0;
	return Math.floor(seconds);
}

/**
 * A chapter stamp: "MM:SS" under an hour, "H:MM:SS" from an hour up.
 * Seconds are floored so a chapter can never claim a time it starts after.
 */
export function formatChapterTime({ seconds }: { seconds: number }): string {
	const whole = toWholeSeconds({ seconds });
	const hours = Math.floor(whole / (MINUTES_PER_HOUR * SECONDS_PER_MINUTE));
	const minutes = Math.floor(
		(whole % (MINUTES_PER_HOUR * SECONDS_PER_MINUTE)) / SECONDS_PER_MINUTE,
	);
	const remainder = whole % SECONDS_PER_MINUTE;

	if (hours > 0) {
		return `${hours}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
	}

	return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

/** The download name for a chapter list, always ending in -chapters.txt. */
export function chaptersFileName({ base }: { base: string }): string {
	return base.length === 0 ? "chapters.txt" : `${base}-chapters.txt`;
}

/**
 * Bookmark times in seconds to a YouTube chapter list.
 *
 * Bookmarks past the end of the video are dropped, bookmarks inside the same
 * whole second collapse to the first, and a video that does not start with a
 * bookmark gets an "Intro" chapter. Warnings mirror YouTube's own rules.
 */
export function chaptersFromBookmarks({
	bookmarks,
	totalSeconds,
}: {
	bookmarks: { time: number; note?: string }[];
	totalSeconds: number;
}): { lines: string[]; warnings: string[] } {
	if (bookmarks.length === 0) {
		return { lines: [], warnings: ["Add bookmarks to make chapters."] };
	}

	const points: { time: number; note?: string; label?: string }[] = [];
	const usedSeconds = new Set<number>();
	for (const bookmark of [...bookmarks].sort((a, b) => a.time - b.time)) {
		if (bookmark.time >= totalSeconds) continue;
		const wholeSecond = Math.floor(bookmark.time);
		if (usedSeconds.has(wholeSecond)) continue;
		usedSeconds.add(wholeSecond);
		points.push({ time: bookmark.time, note: bookmark.note });
	}

	if (points.length === 0 || Math.floor(points[0].time) !== 0) {
		points.unshift({ time: 0, label: "Intro" });
	}

	const chapters = points.map((point, index) => ({
		time: point.time,
		label: point.label ?? (point.note?.trim() || `Chapter ${index + 1}`),
	}));

	const lines = chapters.map(
		(chapter) =>
			`${formatChapterTime({ seconds: chapter.time })} ${chapter.label}`,
	);

	const warnings: string[] = [];
	if (lines.length < MIN_CHAPTERS) {
		warnings.push(`YouTube needs at least ${MIN_CHAPTERS} chapters.`);
	}

	const hasShortChapter = chapters.some((chapter, index) => {
		const next = chapters[index + 1];
		const end = next ? next.time : totalSeconds;
		return end - chapter.time < MIN_CHAPTER_SECONDS;
	});
	if (hasShortChapter) {
		warnings.push(
			`Each chapter must be at least ${MIN_CHAPTER_SECONDS} seconds long.`,
		);
	}

	return { lines, warnings };
}
