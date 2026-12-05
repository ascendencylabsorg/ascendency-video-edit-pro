/**
 * Word-count and time-saved stats for edit-by-transcript.
 *
 * Pure: given the words a transcription produced and the indices the user has
 * marked for cutting, it reports how many words are kept and how much time the
 * cut would remove. Nothing here cuts anything — the Cut button still does that.
 */

/** Seconds are reported to one decimal place. */
function roundSeconds({ seconds }: { seconds: number }): number {
	return Math.round(seconds * 10) / 10;
}

export function transcriptStats({
	words,
	deleted,
}: {
	words: readonly { start: number; end: number }[];
	deleted: ReadonlySet<number>;
}): { totalWords: number; keptWords: number; cutSeconds: number } {
	let keptWords = 0;
	let cutSeconds = 0;

	for (const [index, word] of words.entries()) {
		if (!deleted.has(index)) {
			keptWords += 1;
			continue;
		}
		cutSeconds += Math.max(0, word.end - word.start);
	}

	return {
		totalWords: words.length,
		keptWords,
		cutSeconds: roundSeconds({ seconds: cutSeconds }),
	};
}

export function transcriptStatsLabel({
	stats,
}: {
	stats: { totalWords: number; keptWords: number; cutSeconds: number };
}): string {
	const { totalWords, keptWords, cutSeconds } = stats;
	const plural = totalWords === 1 ? "" : "s";

	if (keptWords === totalWords) {
		return `${totalWords} word${plural}`;
	}

	return `${keptWords} of ${totalWords} words kept · ${cutSeconds.toFixed(1)} s to cut`;
}
