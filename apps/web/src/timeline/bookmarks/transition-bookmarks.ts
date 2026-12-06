import { bookmarkJumpTarget } from "./jump";

export const TRANSITION_BOOKMARK_NOTE = "Transition";
export const TRANSITION_BOOKMARK_COLOR = "#F472B6";

/** Whether a bookmark is a transition bookmark. */
export function isTransitionBookmark({ note }: { note?: string }): boolean {
	return note === TRANSITION_BOOKMARK_NOTE;
}

/**
 * Timeline ticks where the transition after each element starts,
 * deduplicated and ascending.
 *
 * Only elements carrying a `transitionOut` contribute: the cut happens at
 * `startTime + duration`.
 *
 * Pure: no imports, so this stays testable in bun.
 */
export function transitionCutTicks({
	elements,
}: {
	elements: readonly {
		startTime: number;
		duration: number;
		transitionOut?: unknown;
	}[];
}): number[] {
	const cuts = elements
		.filter((element) => element.transitionOut != null)
		.map((element) => element.startTime + element.duration);
	return Array.from(new Set(cuts)).sort((a, b) => a - b);
}

/**
 * Timeline ticks of the transition cut to jump to from `currentTicks`.
 *
 * Shares the bookmark tolerance rules: returns null when there is no
 * transition further along (or back) in that direction.
 */
export function transitionJumpTarget({
	elements,
	currentTicks,
	direction,
}: {
	elements: readonly {
		startTime: number;
		duration: number;
		transitionOut?: unknown;
	}[];
	currentTicks: number;
	direction: "previous" | "next";
}): number | null {
	return bookmarkJumpTarget({
		times: transitionCutTicks({ elements }),
		currentTicks,
		direction,
	});
}
