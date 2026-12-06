import { describe, expect, test } from "bun:test";
import {
	layoutBox,
	layoutCentreOffset,
	layoutTransform,
	OVERLAY_LAYOUTS,
	type OverlayLayoutId,
} from "@/media/overlay-layouts";

const CANVAS = { width: 1920, height: 1080 };
const LANDSCAPE = 16 / 9;
const SQUARE = 1;
const PORTRAIT = 9 / 16;

function box({
	layoutId,
	aspect,
}: {
	layoutId: OverlayLayoutId;
	aspect: number;
}) {
	return layoutBox({ layoutId, canvas: CANVAS, aspect });
}

function offset({
	layoutId,
	aspect,
}: {
	layoutId: OverlayLayoutId;
	aspect: number;
}) {
	return layoutCentreOffset({ box: box({ layoutId, aspect }), canvas: CANVAS });
}

/**
 * Reframe's rule, from `reframe/reframe-clip.ts`: rendering starts from a
 * contain fit, so a picture of `targetWidth` needs the contain-fit scale
 * undone by how wide the source is actually drawn.
 */
function reframeScale({
	canvas,
	sourceSize,
	targetWidth,
}: {
	canvas: { width: number; height: number };
	sourceSize: { width: number; height: number };
	targetWidth: number;
}): number {
	const containScale = Math.min(
		canvas.width / sourceSize.width,
		canvas.height / sourceSize.height,
	);
	return targetWidth / (sourceSize.width * containScale);
}

describe("layoutBox", () => {
	test("corners take 30% of the width with a 4% margin at 16:9", () => {
		expect(box({ layoutId: "top-left", aspect: LANDSCAPE })).toEqual({
			x: 43.2,
			y: 43.2,
			width: 576,
			height: 324,
		});
		expect(box({ layoutId: "bottom-right", aspect: LANDSCAPE })).toEqual({
			x: 1300.8,
			y: 712.8,
			width: 576,
			height: 324,
		});
	});

	test("a portrait picture in a corner is capped at 45% of the height", () => {
		expect(box({ layoutId: "top-left", aspect: PORTRAIT })).toEqual({
			x: 43.2,
			y: 43.2,
			width: 273.375,
			height: 486,
		});
	});

	test("halves fit the picture inside that half, centred", () => {
		expect(box({ layoutId: "left-half", aspect: LANDSCAPE })).toEqual({
			x: 0,
			y: 270,
			width: 960,
			height: 540,
		});
		expect(box({ layoutId: "top-half", aspect: LANDSCAPE })).toEqual({
			x: 480,
			y: 0,
			width: 960,
			height: 540,
		});
		expect(box({ layoutId: "right-half", aspect: PORTRAIT })).toEqual({
			x: 1136.25,
			y: 0,
			width: 607.5,
			height: 1080,
		});
	});

	test("the centre takes half the width, centred on the canvas", () => {
		expect(box({ layoutId: "centre", aspect: LANDSCAPE })).toEqual({
			x: 480,
			y: 270,
			width: 960,
			height: 540,
		});
	});

	test("every layout stays inside the canvas", () => {
		for (const aspect of [LANDSCAPE, SQUARE, PORTRAIT]) {
			for (const layout of OVERLAY_LAYOUTS) {
				const current = box({ layoutId: layout.id, aspect });
				expect(current.x).toBeGreaterThanOrEqual(0);
				expect(current.y).toBeGreaterThanOrEqual(0);
				expect(current.x + current.width).toBeLessThanOrEqual(
					CANVAS.width + 1e-9,
				);
				expect(current.y + current.height).toBeLessThanOrEqual(
					CANVAS.height + 1e-9,
				);
			}
		}
	});
});

describe("layoutCentreOffset", () => {
	test("corners sit the picture away from the canvas centre", () => {
		expect(offset({ layoutId: "top-left", aspect: LANDSCAPE })).toEqual({
			x: -628.8,
			y: -334.8,
		});
		expect(offset({ layoutId: "bottom-right", aspect: LANDSCAPE })).toEqual({
			x: 628.8,
			y: 334.8,
		});
		expect(offset({ layoutId: "top-right", aspect: LANDSCAPE })).toEqual({
			x: 628.8,
			y: -334.8,
		});
	});

	test("halves and the centre sit on a canvas axis", () => {
		expect(offset({ layoutId: "left-half", aspect: LANDSCAPE })).toEqual({
			x: -480,
			y: 0,
		});
		expect(offset({ layoutId: "top-half", aspect: LANDSCAPE })).toEqual({
			x: 0,
			y: -270,
		});
		expect(offset({ layoutId: "centre", aspect: LANDSCAPE })).toEqual({
			x: 0,
			y: 0,
		});
	});
});

describe("layoutTransform", () => {
	test("uses reframe's scale rule: box width over the picture's contain width", () => {
		const sources = [
			{ width: 1920, height: 1080 },
			{ width: 1080, height: 1920 },
			{ width: 1000, height: 1000 },
		];
		for (const sourceSize of sources) {
			const aspect = sourceSize.width / sourceSize.height;
			for (const layout of OVERLAY_LAYOUTS) {
				const current = layoutTransform({
					layoutId: layout.id,
					canvas: CANVAS,
					aspect,
				});
				const targetWidth = box({ layoutId: layout.id, aspect }).width;
				const scale = reframeScale({
					canvas: CANVAS,
					sourceSize,
					targetWidth,
				});
				expect(current.scaleX).toBeCloseTo(scale, 4);
				expect(current.scaleY).toBeCloseTo(scale, 4);
			}
		}
	});

	test("positions the clip by the box's centre offset", () => {
		for (const layout of OVERLAY_LAYOUTS) {
			const current = layoutTransform({
				layoutId: layout.id,
				canvas: CANVAS,
				aspect: LANDSCAPE,
			});
			const centre = offset({ layoutId: layout.id, aspect: LANDSCAPE });
			expect(current.positionX).toBe(centre.x);
			expect(current.positionY).toBe(centre.y);
		}
	});
});

test("OVERLAY_LAYOUTS has nine layouts with unique ids", () => {
	expect(OVERLAY_LAYOUTS).toHaveLength(9);
	expect(new Set(OVERLAY_LAYOUTS.map((layout) => layout.id)).size).toBe(9);
});
