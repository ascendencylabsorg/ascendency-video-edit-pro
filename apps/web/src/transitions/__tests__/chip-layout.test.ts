import { describe, expect, test } from "bun:test";
import { CHIP_HEIGHT_PX, CHIP_MIN_WIDTH_PX, chipLayout } from "../chip-layout";

const S = 120_000;
// 100 px per second at 120_000 ticks/s.
const toPx = (time: number) => time / 1200;

describe("chipLayout", () => {
	test("keeps the window's own width when it is wide enough", () => {
		const layout = chipLayout(
			{ start: 9.5 * S, end: 10.5 * S },
			1,
			toPx,
		);

		expect(layout).toEqual({ left: 950, width: 100 });
	});

	test("widens a narrow window to the minimum chip width, centred on the cut", () => {
		const layout = chipLayout(
			{ start: 9.95 * S, end: 10.05 * S },
			1,
			toPx,
		);

		expect(layout).toEqual({ left: 992, width: CHIP_MIN_WIDTH_PX });
	});

	test("rounds fractional pixels to whole pixels", () => {
		const layout = chipLayout({ start: 0, end: S }, 1, (time) => time / 7000);

		expect(layout).toEqual({ left: 0, width: 17 });
	});

	test("exposes a fixed chip height", () => {
		expect(CHIP_HEIGHT_PX).toBe(16);
	});
});
