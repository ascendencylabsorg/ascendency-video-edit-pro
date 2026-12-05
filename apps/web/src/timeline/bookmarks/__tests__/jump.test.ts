import { describe, expect, test } from "bun:test";
import { BOOKMARK_JUMP_TOLERANCE_TICKS, bookmarkJumpTarget } from "../jump";

const TIMES = [600_000, 0, 240_000];

describe("bookmarkJumpTarget", () => {
	test("next jumps to the first bookmark after the playhead", () => {
		expect(
			bookmarkJumpTarget({ times: TIMES, currentTicks: 0, direction: "next" }),
		).toBe(240_000);
	});

	test("next skips a bookmark the playhead already sits inside the tolerance of", () => {
		expect(
			bookmarkJumpTarget({
				times: TIMES,
				currentTicks: 239_500,
				direction: "next",
			}),
		).toBe(600_000);
	});

	test("next is null past the last bookmark", () => {
		expect(
			bookmarkJumpTarget({
				times: TIMES,
				currentTicks: 600_000,
				direction: "next",
			}),
		).toBeNull();
	});

	test("previous jumps to the last bookmark before the playhead", () => {
		expect(
			bookmarkJumpTarget({
				times: TIMES,
				currentTicks: 600_000,
				direction: "previous",
			}),
		).toBe(240_000);
	});

	test("previous is null at the first bookmark", () => {
		expect(
			bookmarkJumpTarget({
				times: TIMES,
				currentTicks: 0,
				direction: "previous",
			}),
		).toBeNull();
	});

	test("previous finds the nearest bookmark behind the playhead", () => {
		expect(
			bookmarkJumpTarget({
				times: TIMES,
				currentTicks: 300_000,
				direction: "previous",
			}),
		).toBe(240_000);
	});

	test("no bookmarks means nothing to jump to either way", () => {
		expect(
			bookmarkJumpTarget({
				times: [],
				currentTicks: 100_000,
				direction: "next",
			}),
		).toBeNull();
		expect(
			bookmarkJumpTarget({
				times: [],
				currentTicks: 100_000,
				direction: "previous",
			}),
		).toBeNull();
	});

	test("does not mutate the times it is given", () => {
		const times = [600_000, 0, 240_000];
		const timesCopy = structuredClone(times);

		bookmarkJumpTarget({ times, currentTicks: 0, direction: "next" });
		bookmarkJumpTarget({ times, currentTicks: 600_000, direction: "previous" });

		expect(times).toEqual(timesCopy);
	});

	test("the tolerance is 10 ms", () => {
		expect(BOOKMARK_JUMP_TOLERANCE_TICKS).toBe(1_200);
	});
});
