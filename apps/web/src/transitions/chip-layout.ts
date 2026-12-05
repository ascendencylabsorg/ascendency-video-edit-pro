/* eslint-disable opencut/prefer-object-params -- positional maths helper; callers pass zoomLevel explicitly so toPx stays in their hands. */
export const CHIP_MIN_WIDTH_PX = 16;
export const CHIP_HEIGHT_PX = 16;

/**
 * Where a transition chip sits on the timeline. Width is floored at
 * CHIP_MIN_WIDTH_PX so short transitions stay clickable, and the box is
 * centred on the window's middle (the cut for non-overlap transitions).
 */
export function chipLayout(
	window: { start: number; end: number },
	zoomLevel: number,
	toPx: (time: number) => number,
): { left: number; width: number } {
	void zoomLevel;

	const rawLeft = toPx(window.start);
	const rawWidth = toPx(window.end) - rawLeft;
	const width = Math.max(CHIP_MIN_WIDTH_PX, rawWidth);
	const left = rawLeft + rawWidth / 2 - width / 2;

	return { left: Math.round(left), width: Math.round(width) };
}
