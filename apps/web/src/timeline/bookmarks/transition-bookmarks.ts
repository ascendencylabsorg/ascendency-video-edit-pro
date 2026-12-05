export const TRANSITION_BOOKMARK_NOTE = "Transition";
export const TRANSITION_BOOKMARK_COLOR = "#F472B6";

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
