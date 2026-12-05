import { describe, expect, test } from "bun:test";
import {
	accumulatePath,
	corrections,
	estimateMotion,
	LEVELS,
	smoothPath,
	toGray,
	zoomToCover,
} from "@/stabilise/motion";

const SIZE = 128;

/** A deterministic, high-contrast noise field: every pixel is different enough to match. */
function noiseImage({
	size = SIZE,
}: { size?: number } = {}): Uint8ClampedArray {
	const rgba = new Uint8ClampedArray(size * size * 4);
	let seed = 123456789;
	const next = () => {
		// xorshift32, so the "noise" is identical on every run.
		seed ^= seed << 13;
		seed ^= seed >>> 17;
		seed ^= seed << 5;
		return (seed >>> 0) % 256;
	};
	for (let index = 0; index < size * size; index += 1) {
		const value = next();
		rgba[index * 4] = value;
		rgba[index * 4 + 1] = value;
		rgba[index * 4 + 2] = value;
		rgba[index * 4 + 3] = 255;
	}
	return rgba;
}

function grayOf({
	rgba,
	size = SIZE,
}: {
	rgba: Uint8ClampedArray;
	size?: number;
}) {
	return toGray({ rgba, width: size, height: size });
}

/** Shifts an image by a whole number of pixels, filling the exposed edge with the nearest pixel. */
function shiftGray({
	gray,
	dx,
	dy,
	size = SIZE,
}: {
	gray: Float32Array;
	dx: number;
	dy: number;
	size?: number;
}): Float32Array {
	const out = new Float32Array(size * size);
	for (let y = 0; y < size; y += 1) {
		for (let x = 0; x < size; x += 1) {
			const sourceX = Math.min(size - 1, Math.max(0, x - dx));
			const sourceY = Math.min(size - 1, Math.max(0, y - dy));
			out[y * size + x] = gray[sourceY * size + sourceX] ?? 0;
		}
	}
	return out;
}

/** Rotates an image by `degrees` about its centre with bilinear sampling. */
function rotateGray({
	gray,
	degrees,
	size = SIZE,
}: {
	gray: Float32Array;
	degrees: number;
	size?: number;
}): Float32Array {
	const radians = (degrees * Math.PI) / 180;
	const cosine = Math.cos(radians);
	const sine = Math.sin(radians);
	const centre = size / 2;
	const out = new Float32Array(size * size);
	const sample = ({ x, y }: { x: number; y: number }) => {
		const clampedX = Math.min(size - 1, Math.max(0, x));
		const clampedY = Math.min(size - 1, Math.max(0, y));
		return gray[Math.round(clampedY) * size + Math.round(clampedX)] ?? 0;
	};
	for (let y = 0; y < size; y += 1) {
		for (let x = 0; x < size; x += 1) {
			// Inverse rotation: where this output pixel came from in the source.
			const offsetX = x - centre;
			const offsetY = y - centre;
			out[y * size + x] = sample({
				x: centre + offsetX * cosine + offsetY * sine,
				y: centre - offsetX * sine + offsetY * cosine,
			});
		}
	}
	return out;
}

function flatGray({ size = SIZE }: { size?: number } = {}): Float32Array {
	return new Float32Array(size * size).fill(0.5);
}

describe("toGray", () => {
	test("uses Rec. 601 luma weights", () => {
		const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255]);
		const gray = toGray({ rgba, width: 2, height: 1 });

		expect(gray[0]).toBeCloseTo(0.299, 3);
		expect(gray[1]).toBeCloseTo(0.587, 3);
	});
});

describe("estimateMotion", () => {
	test("recovers a pure translation to subpixel accuracy", () => {
		const gray = grayOf({ rgba: noiseImage() });
		const shifted = shiftGray({ gray, dx: 3, dy: -2 });

		const motion = estimateMotion({
			prev: gray,
			next: shifted,
			width: SIZE,
			height: SIZE,
		});

		expect(motion.dx).toBeGreaterThan(2.75);
		expect(motion.dx).toBeLessThan(3.25);
		expect(motion.dy).toBeGreaterThan(-2.25);
		expect(motion.dy).toBeLessThan(-1.75);
	});

	test("measures a two degree rotation about the centre", () => {
		const gray = grayOf({ rgba: noiseImage() });
		const rotated = rotateGray({ gray, degrees: 2 });

		const motion = estimateMotion({
			prev: gray,
			next: rotated,
			width: SIZE,
			height: SIZE,
		});

		const expected = (2 * Math.PI) / 180;
		expect(Math.abs(motion.angle - expected)).toBeLessThan(
			(0.4 * Math.PI) / 180,
		);
	});

	test("reports no motion between featureless frames", () => {
		const motion = estimateMotion({
			prev: flatGray(),
			next: flatGray(),
			width: SIZE,
			height: SIZE,
		});

		expect(motion).toEqual({ dx: 0, dy: 0, angle: 0 });
	});
});

describe("accumulatePath", () => {
	test("sums the motions from a zero origin", () => {
		const path = accumulatePath({
			motions: [
				{ dx: 1, dy: 2, angle: 0.1 },
				{ dx: 1, dy: 2, angle: 0.1 },
				{ dx: -3, dy: 0, angle: 0 },
			],
		});

		expect(path.x).toEqual([0, 1, 2, -1]);
		expect(path.y).toEqual([0, 2, 4, 4]);
		expect(path.a[1]).toBeCloseTo(0.1, 6);
		expect(path.a[3]).toBeCloseTo(0.2, 6);
	});
});

describe("smoothPath", () => {
	test("leaves a constant path untouched", () => {
		const path = {
			x: new Array(60).fill(4),
			y: new Array(60).fill(-3),
			a: new Array(60).fill(0.02),
		};

		const smoothed = smoothPath({ path, radius: LEVELS.recommended });

		for (let index = 0; index < 60; index += 1) {
			expect(smoothed.x[index]).toBeCloseTo(4, 6);
			expect(smoothed.y[index]).toBeCloseTo(-3, 6);
			expect(smoothed.a[index]).toBeCloseTo(0.02, 6);
		}
	});

	test("flattens a zig-zag path", () => {
		const zigZag = Array.from({ length: 60 }, (_unused, index) =>
			index % 2 === 0 ? 5 : -5,
		);

		const smoothed = smoothPath({
			path: { x: zigZag, y: zigZag, a: zigZag },
			radius: LEVELS.recommended,
		});

		const worst = Math.max(...smoothed.x.map((value) => Math.abs(value)));
		expect(worst).toBeLessThan(1.5);
	});
});

describe("corrections", () => {
	test("is the difference between the smooth and the real path", () => {
		const path = { x: [0, 2, 4], y: [0, 0, 0], a: [0, 0, 0] };
		const smoothed = { x: [0, 1, 2], y: [0, 0, 0], a: [0, 0, 0] };

		expect(corrections({ path, smoothed }).dx).toEqual([0, -1, -2]);
	});
});

describe("zoomToCover", () => {
	test("stays at 1x when there is nothing to correct", () => {
		expect(
			zoomToCover({
				corrections: { dx: [0, 0], dy: [0, 0], angle: [0, 0] },
				width: 320,
				height: 180,
			}),
		).toBe(1);
	});

	test("never exceeds the cap, however wild the corrections", () => {
		expect(
			zoomToCover({
				corrections: {
					dx: [400, -400],
					dy: [400, -400],
					angle: [1.5, -1.5],
				},
				width: 320,
				height: 180,
			}),
		).toBe(1.25);
	});

	test("grows with the worst sideways shift", () => {
		expect(
			zoomToCover({
				corrections: { dx: [0, 16], dy: [0, 0], angle: [0, 0] },
				width: 320,
				height: 180,
			}),
		).toBeCloseTo(1.1, 6);
	});
});

describe("LEVELS", () => {
	test("match CapCut's three strengths", () => {
		expect(LEVELS).toEqual({ recommended: 15, smooth: 30, "most-stable": 60 });
	});
});
