import { expect, test } from "bun:test";
import {
	ASPECTS,
	cropWindow,
	fillGaps,
	maskCentroid,
	solvePath,
} from "@/reframe/path";

/** A mask with every pixel background except the right quarter. */
function rightQuarterMask({
	width = 4,
	height = 2,
}: {
	width?: number;
	height?: number;
} = {}) {
	const data = new Float32Array(width * height);
	const firstSubjectColumn = Math.floor(width * 0.75);
	for (let y = 0; y < height; y++) {
		for (let x = firstSubjectColumn; x < width; x++) {
			data[y * width + x] = 1;
		}
	}
	return { data, width, height };
}

test("maskCentroid of a mask lit only in the right quarter sits at x = 0.875", () => {
	const centroid = maskCentroid({ mask: rightQuarterMask({}) });
	if (!centroid) throw new Error("expected a centroid");
	expect(centroid.x).toBeCloseTo(0.875, 10);
	expect(centroid.y).toBeCloseTo(0.5, 10);
	expect(centroid.weight).toBeCloseTo(2, 10);
});

test("maskCentroid of an empty mask is null", () => {
	const empty = {
		data: new Float32Array(4 * 2),
		width: 4,
		height: 2,
	};
	expect(maskCentroid({ mask: empty })).toBeNull();
});

test("fillGaps carries the nearest known centre into the gaps", () => {
	expect(fillGaps({ points: [null, 0.3, null] })).toEqual([0.3, 0.3, 0.3]);
	expect(fillGaps({ points: [0.2, null, null] })).toEqual([0.2, 0.2, 0.2]);
	expect(fillGaps({ points: [null, null] })).toEqual([0.5, 0.5]);
});

test("solvePath holds still while the subject jitters inside the dead zone", () => {
	const xs = Array.from({ length: 120 }, (_unused, index) =>
		index % 2 === 0 ? 0.53 : 0.47,
	);
	const path = solvePath({ xs });
	expect(path).toHaveLength(xs.length);
	const first = path[0];
	for (const centre of path) {
		expect(centre).toBeCloseTo(first, 10);
		expect(Math.abs(centre - 0.5)).toBeLessThanOrEqual(0.03 + 1e-9);
	}
});

test("solvePath follows a step from 0.3 to 0.7", () => {
	const xs = [
		...Array.from({ length: 30 }, () => 0.3),
		...Array.from({ length: 60 }, () => 0.7),
	];
	const path = solvePath({ xs });
	expect(path[0]).toBeCloseTo(0.3, 10);
	expect(path[path.length - 1]).toBeCloseTo(0.7, 2);
	expect(Math.abs(path[path.length - 1] - 0.7)).toBeLessThan(0.02);
});

test("cropWindow narrows a 16:9 frame to 9:16 and clamps at the edges", () => {
	const width = cropWindow({
		centreX: 0.5,
		sourceAspect: 16 / 9,
		targetAspect: ASPECTS["9:16"],
	}).width;
	expect(width).toBe(0.31640625);

	const centred = cropWindow({
		centreX: 0.5,
		sourceAspect: 16 / 9,
		targetAspect: ASPECTS["9:16"],
	});
	expect(centred.left).toBeCloseTo(0.5 - width / 2, 10);

	const atLeftEdge = cropWindow({
		centreX: 0,
		sourceAspect: 16 / 9,
		targetAspect: ASPECTS["9:16"],
	});
	expect(atLeftEdge.left).toBe(0);

	const atRightEdge = cropWindow({
		centreX: 1,
		sourceAspect: 16 / 9,
		targetAspect: ASPECTS["9:16"],
	});
	expect(atRightEdge.left).toBe(1 - width);
});
