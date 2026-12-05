/**
 * Selection helpers for edit-by-transcript.
 *
 * Pure: given the word count and the currently deleted indices, it says which
 * indices the inverse selection covers. Nothing here cuts anything — the
 * existing Cut button still does that.
 */

/**
 * Every index from 0 to `count - 1` that is not already in `deleted`.
 *
 * Deleted indices outside that range are ignored, and neither the input set nor
 * its contents are mutated.
 */
export function invertSelection({
	count,
	deleted,
}: {
	count: number;
	deleted: ReadonlySet<number>;
}): Set<number> {
	const next = new Set<number>();
	for (let index = 0; index < count; index += 1) {
		if (!deleted.has(index)) {
			next.add(index);
		}
	}
	return next;
}

/**
 * The marked words as one line of text.
 *
 * Indexes in `deleted` that fall outside `words` are skipped, each remaining
 * word is trimmed, and the results are joined with a single space in ascending
 * index order. Nothing marked means an empty string.
 */
export function markedWordsText({
	words,
	deleted,
}: {
	words: readonly { text: string }[];
	deleted: ReadonlySet<number>;
}): string {
	const marked: string[] = [];
	for (const index of [...deleted].sort((left, right) => left - right)) {
		const word = words[index];
		if (!word) continue;

		const text = word.text.trim();
		if (text !== "") {
			marked.push(text);
		}
	}

	return marked.join(" ");
}

/**
 * The unmarked (kept) words as one line of text.
 *
 * Walks every index from 0 to `words.length - 1` in order, skipping indexes in
 * `deleted`. Each remaining word is trimmed and empty results are dropped, then
 * the rest are joined with a single space. The input set is never mutated.
 */
export function keptWordsText({
	words,
	deleted,
}: {
	words: readonly { text: string }[];
	deleted: ReadonlySet<number>;
}): string {
	const kept: string[] = [];
	for (let index = 0; index < words.length; index += 1) {
		if (deleted.has(index)) continue;

		const word = words[index];
		if (!word) continue;

		const text = word.text.trim();
		if (text !== "") {
			kept.push(text);
		}
	}

	return kept.join(" ");
}
