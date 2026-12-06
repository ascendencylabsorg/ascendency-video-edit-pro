/**
 * One-tap layouts for a picture-in-picture clip.
 *
 * The presets are Kdenlive's "Position and Zoom" / Shotcut's "Size, Position &
 * Rotate" ones: each layout is a target rectangle on the canvas (a corner, a
 * half, the centre) that the clip's picture is fitted into. The maths here only
 * turns a layout into that rectangle and then into the clip's transform, the
 * same way `reframe/reframe-clip.ts` turns a wanted picture size into scale and
 * position: rendering starts from a contain fit, so the scale is measured
 * against the picture as it is drawn at scale 1.
 *
 * All sizes are canvas pixels with the origin at the top-left, so positive y is
 * down.
 */

/** Fraction of the smaller canvas side left free at the canvas edge. */
const MARGIN_FRACTION = 0.04;
/** A corner layout's picture is this wide, before the height limit bites. */
const CORNER_WIDTH_FRACTION = 0.3;
/** A corner layout's picture may not be taller than this fraction of the canvas. */
const CORNER_HEIGHT_LIMIT = 0.45;
/** A centred layout's picture is this wide, before the height limit bites. */
const CENTRE_WIDTH_FRACTION = 0.5;
/** A centred layout's picture may not be taller than this fraction of the canvas. */
const CENTRE_HEIGHT_LIMIT = 0.5;

export type OverlayLayoutId =
	| "top-left"
	| "top-right"
	| "bottom-left"
	| "bottom-right"
	| "left-half"
	| "right-half"
	| "top-half"
	| "bottom-half"
	| "centre";

export const OVERLAY_LAYOUTS: { id: OverlayLayoutId; label: string }[] = [
	{ id: "top-left", label: "Top left" },
	{ id: "top-right", label: "Top right" },
	{ id: "bottom-left", label: "Bottom left" },
	{ id: "bottom-right", label: "Bottom right" },
	{ id: "left-half", label: "Left half" },
	{ id: "right-half", label: "Right half" },
	{ id: "top-half", label: "Top half" },
	{ id: "bottom-half", label: "Bottom half" },
	{ id: "centre", label: "Centre" },
];

export interface LayoutBox {
	x: number;
	y: number;
	width: number;
	height: number;
}

interface CanvasSize {
	width: number;
	height: number;
}

/** Keeps the canvas-pixel results readable; a box never needs more precision. */
function round4({ value }: { value: number }): number {
	return Math.round(value * 10000) / 10000;
}

/** The picture fitted inside `region`, large as it goes, centred in it. */
function containInRegion({
	region,
	aspect,
}: {
	region: LayoutBox;
	aspect: number;
}): LayoutBox {
	const width = Math.min(region.width, region.height * aspect);
	const height = width / aspect;
	return {
		x: region.x + (region.width - width) / 2,
		y: region.y + (region.height - height) / 2,
		width,
		height,
	};
}

/** A corner picture: a fixed share of the width, capped in height. */
function cornerSize({
	canvas,
	aspect,
}: {
	canvas: CanvasSize;
	aspect: number;
}): { width: number; height: number } {
	const width = CORNER_WIDTH_FRACTION * canvas.width;
	const height = width / aspect;
	const limit = CORNER_HEIGHT_LIMIT * canvas.height;
	if (height > limit) return { width: limit * aspect, height: limit };
	return { width, height };
}

/** The canvas half a half-layout fits its picture into. */
function halfRegion({
	layoutId,
	canvas,
}: {
	layoutId: OverlayLayoutId;
	canvas: CanvasSize;
}): LayoutBox {
	const halfWidth = canvas.width / 2;
	const halfHeight = canvas.height / 2;
	switch (layoutId) {
		case "left-half":
			return { x: 0, y: 0, width: halfWidth, height: canvas.height };
		case "right-half":
			return { x: halfWidth, y: 0, width: halfWidth, height: canvas.height };
		case "top-half":
			return { x: 0, y: 0, width: canvas.width, height: halfHeight };
		default:
			return { x: 0, y: halfHeight, width: canvas.width, height: halfHeight };
	}
}

function cornerBox({
	layoutId,
	canvas,
	aspect,
}: {
	layoutId: OverlayLayoutId;
	canvas: CanvasSize;
	aspect: number;
}): LayoutBox {
	const margin = MARGIN_FRACTION * Math.min(canvas.width, canvas.height);
	const { width, height } = cornerSize({ canvas, aspect });
	const y =
		layoutId === "top-left" || layoutId === "top-right"
			? margin
			: canvas.height - margin - height;
	const x =
		layoutId === "top-left" || layoutId === "bottom-left"
			? margin
			: canvas.width - margin - width;
	return { x, y, width, height };
}

function centredBox({
	canvas,
	aspect,
}: {
	canvas: CanvasSize;
	aspect: number;
}): LayoutBox {
	const width = CENTRE_WIDTH_FRACTION * canvas.width;
	const height = width / aspect;
	const limit = CENTRE_HEIGHT_LIMIT * canvas.height;
	const size =
		height > limit
			? { width: limit * aspect, height: limit }
			: { width, height };
	return {
		x: (canvas.width - size.width) / 2,
		y: (canvas.height - size.height) / 2,
		...size,
	};
}

/**
 * The target rectangle for one layout on a canvas, where `aspect` is the source
 * picture's width / height. Corners get a small picture near the edge; halves
 * fit the picture inside that half; the centre takes half the width.
 */
export function layoutBox({
	layoutId,
	canvas,
	aspect,
}: {
	layoutId: OverlayLayoutId;
	canvas: CanvasSize;
	aspect: number;
}): LayoutBox {
	const box = (() => {
		switch (layoutId) {
			case "top-left":
			case "top-right":
			case "bottom-left":
			case "bottom-right":
				return cornerBox({ layoutId, canvas, aspect });
			case "left-half":
			case "right-half":
			case "top-half":
			case "bottom-half":
				return containInRegion({
					region: halfRegion({ layoutId, canvas }),
					aspect,
				});
			default:
				return centredBox({ canvas, aspect });
		}
	})();
	return {
		x: round4({ value: box.x }),
		y: round4({ value: box.y }),
		width: round4({ value: box.width }),
		height: round4({ value: box.height }),
	};
}

/**
 * How far the box's centre sits from the canvas centre, in canvas pixels — the
 * clip's position transform. Positive y is down.
 */
export function layoutCentreOffset({
	box,
	canvas,
}: {
	box: LayoutBox;
	canvas: CanvasSize;
}): { x: number; y: number } {
	return {
		x: round4({ value: box.x + box.width / 2 - canvas.width / 2 }),
		y: round4({ value: box.y + box.height / 2 - canvas.height / 2 }),
	};
}

/**
 * The position and scale that draw the clip's picture inside the layout's box.
 *
 * Rendering fits the source into the canvas with `contain` and then applies the
 * clip's uniform scale, so the picture's width at scale 1 is
 * `min(canvasWidth, canvasHeight * aspect)`; the scale is the box width over
 * that, exactly the rule `reframe-clip.ts` measures its fill against.
 */
export function layoutTransform({
	layoutId,
	canvas,
	aspect,
}: {
	layoutId: OverlayLayoutId;
	canvas: CanvasSize;
	aspect: number;
}): { positionX: number; positionY: number; scaleX: number; scaleY: number } {
	const box = layoutBox({ layoutId, canvas, aspect });
	const offset = layoutCentreOffset({ box, canvas });
	const drawnWidth = Math.min(canvas.width, canvas.height * aspect);
	const scale = round4({ value: box.width / drawnWidth });
	return {
		positionX: offset.x,
		positionY: offset.y,
		scaleX: scale,
		scaleY: scale,
	};
}
