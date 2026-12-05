/**
 * Word-list helpers for edit-by-transcript.
 *
 * Kept pure so the transcript tab only has to render what these return: the
 * words a transcription result yields, and the selection of words a click or a
 * shift-click leaves behind. Neither helper mutates what it is given.
 */
import type {
	TranscriptionResult,
	TranscriptionWord,
} from "@/transcription/types";

/** Every spoken word in the result, in time order, with blank entries dropped. */
export function wordsFromResult({
	result,
}: {
	result: TranscriptionResult;
}): TranscriptionWord[] {
	const words: TranscriptionWord[] = [];

	for (const segment of result.segments) {
		if (!segment.words) continue;

		for (const word of segment.words) {
			if (word.text.trim().length === 0) continue;
			words.push({ text: word.text, start: word.start, end: word.end });
		}
	}

	return words.sort((left, right) => left.start - right.start);
}

/** Flips one word in or out of the selection, returning a new set. */
export function toggleWord({
	deleted,
	index,
}: {
	deleted: ReadonlySet<number>;
	index: number;
}): Set<number> {
	const next = new Set(deleted);

	if (next.has(index)) {
		next.delete(index);
	} else {
		next.add(index);
	}

	return next;
}

/**
 * Shift-click: if `to` is already deleted the whole run is restored, otherwise
 * the run from `from` to `to` (inclusive, in either direction) is deleted.
 */
export function toggleRange({
	deleted,
	from,
	to,
}: {
	deleted: ReadonlySet<number>;
	from: number;
	to: number;
}): Set<number> {
	const start = Math.min(from, to);
	const end = Math.max(from, to);
	const restore = deleted.has(to);
	const next = new Set(deleted);

	for (let index = start; index <= end; index += 1) {
		if (restore) {
			next.delete(index);
		} else {
			next.add(index);
		}
	}

	return next;
}
