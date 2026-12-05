/**
 * Phrase search for edit-by-transcript.
 *
 * Pure: given the transcript words and a typed query, it reports which runs of
 * consecutive words spell the query so the transcript tab can highlight them
 * for review. Nothing here cuts anything — the existing Cut button still does.
 */

import { normaliseWord } from "./fillers";

/** Normalised, non-empty search terms; a blank query yields none. */
function queryParts({ query }: { query: string }): string[] {
	return query
		.split(/\s+/)
		.map((part) => normaliseWord({ text: part }))
		.filter((part) => part.length > 0);
}

/**
 * Each run of consecutive words that spells the query, as its own list of
 * indices. Runs never overlap: after a match, scanning resumes after its last
 * word.
 */
export function findPhraseMatches({
	words,
	query,
}: {
	words: { text: string }[];
	query: string;
}): number[][] {
	const parts = queryParts({ query });
	if (parts.length === 0) return [];

	const matches: number[][] = [];
	let index = 0;

	while (index + parts.length <= words.length) {
		const end = index + parts.length;
		let offset = 0;
		while (
			offset < parts.length &&
			normaliseWord({ text: words[index + offset]?.text ?? "" }) ===
				parts[offset]
		) {
			offset += 1;
		}

		if (offset === parts.length) {
			matches.push(
				Array.from({ length: parts.length }, (_, step) => index + step),
			);
			index = end;
			continue;
		}

		index += 1;
	}

	return matches;
}

/** Every matched index, ascending and unique. */
export function flattenMatches({
	matches,
}: {
	matches: number[][];
}): number[] {
	const found = new Set<number>();
	for (const match of matches) {
		for (const index of match) {
			found.add(index);
		}
	}

	return [...found].sort((left, right) => left - right);
}
