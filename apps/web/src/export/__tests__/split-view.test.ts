import { describe, expect, test } from "bun:test";
import { splitViewFileName, splitViewRects } from "../split-view";

describe("splitViewRects", () => {
	test("splits an even width into two equal halves", () => {
		expect(splitViewRects({ width: 1920, height: 1080 })).toEqual({
			left: { x: 0, width: 960 },
			right: { x: 960, width: 960 },
			divider: { x: 959, width: 2 },
			height: 1080,
		});
	});

	test("gives an odd extra column to the right half", () => {
		const rects = splitViewRects({ width: 1081, height: 1080 });

		expect(rects.left.width).toBe(540);
		expect(rects.right).toEqual({ x: 540, width: 541 });
		expect(rects.divider.x).toBe(539);
	});
});

describe("splitViewFileName", () => {
	test("marks the name before the extension", () => {
		expect(splitViewFileName({ name: "holiday.mp4" })).toBe(
			"holiday (before-after).mp4",
		);
	});

	test("marks a name that has no extension", () => {
		expect(splitViewFileName({ name: "holiday" })).toBe(
			"holiday (before-after)",
		);
	});
});
