import { describe, expect, test } from "bun:test";
import {
	trackTemplate,
	toGrayFrame,
	type Box,
	type GrayFrame,
} from "@/tracking/match";

const FRAME_WIDTH = 64;
const FRAME_HEIGHT = 48;
const SQUARE_SIZE = 8;

/** A black frame with one white square at `x, y`. */
function frameWithSquare({ x, y }: { x: number; y: number }): GrayFrame {
	const data = new Uint8Array(FRAME_WIDTH * FRAME_HEIGHT);
	for (let row = 0; row < SQUARE_SIZE; row += 1) {
		for (let column = 0; column < SQUARE_SIZE; column += 1) {
			data[(y + row) * FRAME_WIDTH + x + column] = 255;
		}
	}
	return { data, width: FRAME_WIDTH, height: FRAME_HEIGHT };
}

/** Frames with the square walking by `stepX, stepY` each frame. */
function movingFrames({
	from,
	stepX,
	stepY,
	count,
}: {
	from: { x: number; y: number };
	stepX: number;
	stepY: number;
	count: number;
}): GrayFrame[] {
	return Array.from({ length: count }, (_unused, index) =>
		frameWithSquare({
			x: from.x + stepX * index,
			y: from.y + stepY * index,
		}),
	);
}

const squareBox: Box = {
	x: 10,
	y: 8,
	w: SQUARE_SIZE,
	h: SQUARE_SIZE,
};

describe("toGrayFrame", () => {
	test("reads a white pixel as full-range luma, not a wrapped byte", () => {
		const rgba = new Uint8ClampedArray(4 * 4);
		// Pixel 0 is pure white; every other pixel stays black.
		rgba[0] = 255;
		rgba[1] = 255;
		rgba[2] = 255;
		rgba[3] = 255;

		const frame = toGrayFrame({ rgba, width: 2, height: 2 });

		expect(frame.width).toBe(2);
		expect(frame.height).toBe(2);
		expect(frame.data).toHaveLength(4);
		expect(frame.data[0]).toBe(255);
		expect(frame.data[1]).toBe(0);
	});
});

describe("trackTemplate", () => {
	test("follows a square moving 3 px right and 2 px down per frame", () => {
		const frames = movingFrames({
			from: { x: squareBox.x, y: squareBox.y },
			stepX: 3,
			stepY: 2,
			count: 5,
		});

		expect(trackTemplate({ frames, box: squareBox })).toEqual([
			{ dx: 0, dy: 0 },
			{ dx: 3, dy: 2 },
			{ dx: 6, dy: 4 },
			{ dx: 9, dy: 6 },
			{ dx: 12, dy: 8 },
		]);
	});

	test("reports no movement when the square stays put", () => {
		const frames = movingFrames({
			from: { x: squareBox.x, y: squareBox.y },
			stepX: 0,
			stepY: 0,
			count: 4,
		});

		expect(trackTemplate({ frames, box: squareBox })).toEqual([
			{ dx: 0, dy: 0 },
			{ dx: 0, dy: 0 },
			{ dx: 0, dy: 0 },
			{ dx: 0, dy: 0 },
		]);
	});

	test("follows a square moving 4 px left per frame", () => {
		const box: Box = { x: 30, y: 8, w: SQUARE_SIZE, h: SQUARE_SIZE };
		const frames = movingFrames({
			from: { x: box.x, y: box.y },
			stepX: -4,
			stepY: 0,
			count: 3,
		});

		expect(trackTemplate({ frames, box })).toEqual([
			{ dx: 0, dy: 0 },
			{ dx: -4, dy: 0 },
			{ dx: -8, dy: 0 },
		]);
	});

	test("never reads outside the frame for a box at the frame edge", () => {
		const box: Box = { x: 0, y: 0, w: SQUARE_SIZE, h: SQUARE_SIZE };
		const frames = movingFrames({
			from: { x: 0, y: 0 },
			stepX: 1,
			stepY: 1,
			count: 3,
		});

		const displacements = trackTemplate({ frames, box });

		expect(displacements).toHaveLength(frames.length);
		for (const { dx, dy } of displacements) {
			expect(Number.isFinite(dx)).toBe(true);
			expect(Number.isFinite(dy)).toBe(true);
			expect(box.x + dx).toBeGreaterThanOrEqual(0);
			expect(box.y + dy).toBeGreaterThanOrEqual(0);
			expect(box.x + dx + box.w).toBeLessThanOrEqual(FRAME_WIDTH);
			expect(box.y + dy + box.h).toBeLessThanOrEqual(FRAME_HEIGHT);
		}
	});
});
