/**
 * Highlight detection for turning a long clip into shorts.
 *
 * The density idea is the one auto-editor uses (github.com/WyattBlue/auto-editor
 * keeps the parts with the most going on): the busiest stretches of speech make
 * the best short. Here "busy" is words per second over a span of whole
 * sentences, so nothing worth keeping is cut mid-sentence.
 *
 * Pure: given the words a transcription produced, it returns the spans a caller
 * may keep. Nothing here cuts anything — the transcript tab hands the result to
 * its existing cut path.
 */
import type { TranscriptionWord } from "@/transcription/types";

export interface Highlight {
	start: number;
	end: number;
	firstWordIndex: number;
	lastWordIndex: number;
	text: string;
	score: number;
}

export interface HighlightOptions {
	/** A span shorter than this is not worth a short. */
	minSeconds?: number;
	/** A span longer than this is no longer a short. */
	maxSeconds?: number;
	/** How many non-overlapping spans to return. */
	count?: number;
}

export const HIGHLIGHT_DEFAULTS = {
	minSeconds: 15,
	maxSeconds: 60,
	count: 3,
} as const;

/** A pause longer than this ends a sentence even without punctuation. */
const SILENCE_SECONDS = 0.8;

/** How much of the span's words the caller gets as a label. */
const TEXT_LIMIT = 80;

interface ResolvedOptions {
	minSeconds: number;
	maxSeconds: number;
	count: number;
}

interface Sentence {
	first: number;
	last: number;
}

const hasTerminalPunctuation = ({ text }: { text: string }): boolean =>
	/[.!?]$/u.test(text.trimEnd());

const isSilentGap = ({
	words,
	index,
}: {
	words: TranscriptionWord[];
	index: number;
}): boolean => {
	const next = words[index + 1];
	if (!next) return false;
	return next.start - words[index].end > SILENCE_SECONDS;
};

function resolveOptions({
	options,
}: {
	options?: HighlightOptions;
}): ResolvedOptions {
	return {
		minSeconds: options?.minSeconds ?? HIGHLIGHT_DEFAULTS.minSeconds,
		maxSeconds: options?.maxSeconds ?? HIGHLIGHT_DEFAULTS.maxSeconds,
		count: options?.count ?? HIGHLIGHT_DEFAULTS.count,
	};
}

/**
 * The sentence each word belongs to, as inclusive first/last indices.
 *
 * A sentence ends at a word whose text ends with ".", "!", or "?", before a
 * silence longer than `SILENCE_SECONDS`, or at the last word.
 */
export function sentenceRanges({
	words,
}: {
	words: TranscriptionWord[];
}): Sentence[] {
	const sentences: Sentence[] = [];
	let first = 0;

	for (let index = 0; index < words.length; index += 1) {
		const endsHere =
			hasTerminalPunctuation({ text: words[index].text }) ||
			isSilentGap({ words, index }) ||
			index === words.length - 1;
		if (!endsHere) continue;

		sentences.push({ first, last: index });
		first = index + 1;
	}

	return sentences;
}

function spanText({
	words,
	first,
	last,
}: {
	words: TranscriptionWord[];
	first: number;
	last: number;
}): string {
	const joined = words
		.slice(first, last + 1)
		.map((word) => word.text.trim())
		.join(" ");
	return joined.slice(0, TEXT_LIMIT);
}

/**
 * Every sentence-aligned span that fits between `minSeconds` and `maxSeconds`.
 *
 * From each sentence start it grows one sentence at a time while the span stays
 * within `maxSeconds`, keeps the longest such span, and scores it by words per
 * second. A pause long enough to end a sentence also ends a span: a highlight is
 * continuous talking, never dead air bridged to the next block.
 */
function buildCandidates({
	words,
	options,
}: {
	words: TranscriptionWord[];
	options: ResolvedOptions;
}): Highlight[] {
	const sentences = sentenceRanges({ words });
	const candidates: Highlight[] = [];

	for (const [start, sentence] of sentences.entries()) {
		const startSeconds = words[sentence.first].start;
		let longest: Sentence | null = null;

		for (let end = start; end < sentences.length; end += 1) {
			if (end > start) {
				const previous = sentences[end - 1];
				const gap =
					words[sentences[end].first].start - words[previous.last].end;
				if (gap > SILENCE_SECONDS) break;
			}

			const endSeconds = words[sentences[end].last].end;
			if (endSeconds - startSeconds > options.maxSeconds) break;
			longest = sentences[end];
		}

		if (!longest) continue;

		const endSeconds = words[longest.last].end;
		const seconds = endSeconds - startSeconds;
		if (seconds < options.minSeconds) continue;

		const wordCount = longest.last - sentence.first + 1;
		candidates.push({
			start: startSeconds,
			end: endSeconds,
			firstWordIndex: sentence.first,
			lastWordIndex: longest.last,
			text: spanText({
				words,
				first: sentence.first,
				last: longest.last,
			}),
			score: seconds > 0 ? wordCount / seconds : 0,
		});
	}

	return candidates;
}

const overlaps = ({ left, right }: { left: Highlight; right: Highlight }) =>
	left.start < right.end && right.start < left.end;

/**
 * The densest non-overlapping spans in the words, best first by score at pick
 * time and returned in timeline order.
 *
 * Empty input means no highlights.
 */
export function findHighlights({
	words,
	options,
}: {
	words: TranscriptionWord[];
	options?: HighlightOptions;
}): Highlight[] {
	if (words.length === 0) return [];

	const resolved = resolveOptions({ options });
	if (resolved.count <= 0) return [];

	const candidates = buildCandidates({ words, options: resolved }).sort(
		(left, right) => right.score - left.score || left.start - right.start,
	);

	const picked: Highlight[] = [];
	for (const candidate of candidates) {
		if (picked.length >= resolved.count) break;
		if (picked.some((other) => overlaps({ left: other, right: candidate }))) {
			continue;
		}
		picked.push({
			start: candidate.start,
			end: candidate.end,
			firstWordIndex: candidate.firstWordIndex,
			lastWordIndex: candidate.lastWordIndex,
			text: candidate.text,
			score: candidate.score,
		});
	}

	return picked.sort((left, right) => left.start - right.start);
}
