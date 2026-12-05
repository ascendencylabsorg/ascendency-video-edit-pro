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
