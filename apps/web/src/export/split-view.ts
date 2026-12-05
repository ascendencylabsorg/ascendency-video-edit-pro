/** Where the left and right halves of a split-view export sit. */
export type SplitViewRects = {
	left: { x: number; width: number };
	right: { x: number; width: number };
	divider: { x: number; width: number };
	height: number;
};

/**
 * The geometry of a before/after frame: the input scene on the left, the
 * result on the right, and the divider line between them.
 */
export function splitViewRects({
	width,
	height,
}: {
	width: number;
	height: number;
}): SplitViewRects {
	const half = Math.floor(width / 2);

	return {
		left: { x: 0, width: half },
		right: { x: half, width: width - half },
		divider: { x: half - 1, width: 2 },
		height,
	};
}

/** "holiday.mp4" -> "holiday (before-after).mp4", "holiday" -> "holiday (before-after)". */
export function splitViewFileName({ name }: { name: string }): string {
	const extensionDot = name.lastIndexOf(".");
	if (extensionDot <= 0) {
		return `${name} (before-after)`;
	}

	return `${name.slice(0, extensionDot)} (before-after)${name.slice(extensionDot)}`;
}
