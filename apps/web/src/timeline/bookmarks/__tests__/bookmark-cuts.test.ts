import { describe, expect, test } from "bun:test";
import { bookmarkSourceSeconds } from "../bookmark-cuts";

const PER_SECOND = 120_000;

const element = {
	startTime: 120_000,
	duration: 600_000,
	trimStart: 240_000,
};

describe("bookmarkSourceSeconds", () => {
	test("maps a timeline bookmark back to source seconds", () => {
		expect(
			bookmarkSourceSeconds({ bookmarkTicks: [240_000], element }),
		).toEqual([3]);
	});

	test("drops bookmarks on the clip edges and outside it", () => {
		expect(
			bookmarkSourceSeconds({
				bookmarkTicks: [120_000, 720_000, 900_000],
				element,
			}),
		).toEqual([]);
	});

	test("accounts for the clip's retime rate", () => {
		expect(
			bookmarkSourceSeconds({
				bookmarkTicks: [240_000],
				element: { ...element, retime: { rate: 2 } },
			}),
		).toEqual([4]);
	});

	test("round-trips through SplitAtCutsCommand's source -> timeline mapping", () => {
		const rate = 1.5;
		const clipStart = element.startTime;
		const clipEnd = element.startTime + element.duration;

		for (const tick of [200_000, 400_000, 660_000]) {
			const [seconds] = bookmarkSourceSeconds({
				bookmarkTicks: [tick],
				element: { ...element, retime: { rate } },
			});

			// Forward mapping used by SplitAtCutsCommand (ignoring frame snapping).
			const forward =
				clipStart + (seconds * PER_SECOND - element.trimStart) / rate;

			expect(forward).toBe(tick);
			expect(tick).toBeGreaterThan(clipStart);
			expect(tick).toBeLessThan(clipEnd);
		}
	});

	test("sorts and de-duplicates the bookmarks it is given", () => {
		expect(
			bookmarkSourceSeconds({
				bookmarkTicks: [480_000, 240_000, 480_000],
				element,
			}),
		).toEqual([3, 5]);
	});
});
