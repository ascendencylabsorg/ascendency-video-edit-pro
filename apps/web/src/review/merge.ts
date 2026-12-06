/** A comment on the timeline: a tick time with an optional note and colour. */
export interface ReviewComment {
	time: number;
	note?: string;
	color?: string;
}

/** Two markers this close are the same comment coming back, not a second one. */
const MERGE_WINDOW_TICKS = 1200;

function commentFrom({
	time,
	note,
	color,
}: {
	time: number;
	note?: string;
	color?: string;
}): ReviewComment {
	const comment: ReviewComment = { time };
	if (note !== undefined) {
		comment.note = note;
	}
	if (color !== undefined) {
		comment.color = color;
	}
	return comment;
}

/**
 * Comments that came back from another copy of the review page, folded into
 * the markers this edit already has. A returning marker keeps the time it was
 * placed at, so importing the same reply twice cannot nudge a marker, and only
 * its newest note (and colour, when it carries one) wins. The rest are added.
 */
export function mergeBookmarks({
	existing,
	incoming,
}: {
	existing: readonly ReviewComment[];
	incoming: readonly ReviewComment[];
}): ReviewComment[] {
	const merged: ReviewComment[] = existing.map((bookmark) =>
		commentFrom({
			time: bookmark.time,
			note: bookmark.note,
			color: bookmark.color,
		}),
	);

	for (const comment of incoming) {
		let nearestIndex = -1;
		let nearestDistance = Number.POSITIVE_INFINITY;
		merged.forEach((marker, index) => {
			const distance = Math.abs(marker.time - comment.time);
			if (distance <= MERGE_WINDOW_TICKS && distance < nearestDistance) {
				nearestDistance = distance;
				nearestIndex = index;
			}
		});

		const nearest = nearestIndex === -1 ? null : merged[nearestIndex];
		if (!nearest) {
			merged.push(
				commentFrom({
					time: comment.time,
					note: comment.note,
					color: comment.color,
				}),
			);
			continue;
		}

		merged[nearestIndex] = commentFrom({
			time: nearest.time,
			note: comment.note,
			color: comment.color ?? nearest.color,
		});
	}

	return merged.slice().sort((a, b) => a.time - b.time);
}
