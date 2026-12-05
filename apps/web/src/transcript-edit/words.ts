/**
 * Word-list helpers for edit-by-transcript.
 *
 * Kept pure so the transcript tab only has to render what these return: the
 * words a transcription result yields, and the selection of words a click or a
 * shift-click leaves behind. Neither helper mutates what it is given.
 */
import type {
	TranscriptionResult,
	TranscriptionSegment,
	TranscriptionWord,
} from "@/transcription/types";

/**
 * A phrase-only segment (the transcription service falls back to phrases when
 * the model cannot time single words) split on spaces, sharing the phrase's
 * time between its words by character count. Approximate, but it keeps every
 * cut inside the phrase it belongs to.
 */
function approximateWords({
	segment,
}: {
	segment: TranscriptionSegment;
}): TranscriptionWord[] {
	const pieces = segment.text.split(/\s+/u).filter((piece) => piece.length > 0);
	const totalChars = pieces.reduce((sum, piece) => sum + piece.length, 0);
	const span = segment.end - segment.start;
	if (totalChars === 0 || !(span > 0)) return [];

	let charsSoFar = 0;
	return pieces.map((piece) => {
		const start = segment.start + (span * charsSoFar) / totalChars;
		charsSoFar += piece.length;
		const end = segment.start + (span * charsSoFar) / totalChars;
		return { text: ` ${piece}`, start, end };
	});
}

/**
 * Every spoken word in the result, in time order, with blank entries dropped.
 * When no segment carries word timings (phrase fallback), words are estimated
 * from each phrase's text and time span.
 */
export function wordsFromResult({
	result,
}: {
	result: TranscriptionResult;
}): TranscriptionWord[] {
	const words: TranscriptionWord[] = [];
	const hasWordTimings = result.segments.some(
		(segment) => (segment.words?.length ?? 0) > 0,
	);
	if (!hasWordTimings) {
		return result.segments
			.flatMap((segment) => approximateWords({ segment }))
			.sort((left, right) => left.start - right.start);
	}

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
