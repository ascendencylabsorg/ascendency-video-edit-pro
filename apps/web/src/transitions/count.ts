export function transitionCount({
	elements,
}: {
	elements: readonly { transitionOut?: unknown }[];
}): number {
	return elements.filter(
		(element) =>
			element.transitionOut !== undefined && element.transitionOut !== null,
	).length;
}

export function transitionCountLabel({ count }: { count: number }): string {
	if (count === 0) return "No transitions on the main track yet.";
	if (count === 1) return "1 transition on the main track.";

	return `${count} transitions on the main track.`;
}
