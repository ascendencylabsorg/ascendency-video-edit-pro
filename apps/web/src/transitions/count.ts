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

export function appliedToAllLabel({
	count,
	presetName,
}: {
	count: number;
	presetName: string;
}): string {
	if (count === 0) return `${presetName} could not be added to any cut.`;
	if (count === 1) return `${presetName} added to 1 cut.`;

	return `${presetName} added to ${count} cuts.`;
}
