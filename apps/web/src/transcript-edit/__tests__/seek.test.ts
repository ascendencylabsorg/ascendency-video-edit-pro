import { describe, expect, test } from "bun:test";
import { wordTimelineTicks } from "..";

const s = 120_000;

/** A 5 s clip that starts at 1 s on the timeline, trimmed 2 s into its source. */
const element = { startTime: 1 * s, duration: 5 * s, trimStart: 2 * s };

describe("wordTimelineTicks", () => {
	test("maps a source second onto the timeline", () => {
		// 120000 + (3 * 120000 - 240000) = 240000.
		expect(wordTimelineTicks({ seconds: 3, element })).toBe(240_000);
	});

	test("the clip start is inside the clip", () => {
		// 120000 + (2 * 120000 - 240000) = 120000, the first tick of the clip.
		expect(wordTimelineTicks({ seconds: 2, element })).toBe(120_000);
	});

	test("returns null for a word trimmed away before the clip", () => {
		expect(wordTimelineTicks({ seconds: 1.5, element })).toBeNull();
	});

	test("returns null at the exclusive end of the clip", () => {
		// 120000 + (7 * 120000 - 240000) = 720000 = startTime + duration.
		expect(wordTimelineTicks({ seconds: 7, element })).toBeNull();
	});

	test("halves the offset at 2x", () => {
		// 120000 + (4 * 120000 - 240000) / 2 = 240000.
		expect(
			wordTimelineTicks({
				seconds: 4,
				element: { ...element, retime: { rate: 2 } },
			}),
		).toBe(240_000);
	});

	test("an empty retime is 1x", () => {
		expect(
			wordTimelineTicks({ seconds: 3, element: { ...element, retime: {} } }),
		).toBe(240_000);
	});

	test("rounds fractional seconds to whole ticks", () => {
		expect(wordTimelineTicks({ seconds: 2.0000041, element })).toBe(120_000);
	});
});
