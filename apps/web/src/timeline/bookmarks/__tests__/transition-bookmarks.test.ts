import { describe, expect, test } from "bun:test";
import {
	isTransitionBookmark,
	TRANSITION_BOOKMARK_COLOR,
	TRANSITION_BOOKMARK_NOTE,
	transitionCutTicks,
	transitionJumpTarget,
} from "../transition-bookmarks";

describe("transitionCutTicks", () => {
	test("returns the cut for every element with a transition, ascending", () => {
		const elements = [
			{ startTime: 1_800_000, duration: 600_000, transitionOut: {} },
			{ startTime: 0, duration: 1_200_000, transitionOut: {} },
			{ startTime: 1_200_000, duration: 600_000 },
		];

		expect(transitionCutTicks({ elements })).toEqual([1_200_000, 2_400_000]);
	});

	test("treats a null transitionOut as no transition", () => {
		const elements = [
			{ startTime: 0, duration: 600_000, transitionOut: null },
			{ startTime: 600_000, duration: 600_000, transitionOut: {} },
			{ startTime: 1_200_000, duration: 600_000 },
		];

		expect(transitionCutTicks({ elements })).toEqual([1_200_000]);
	});

	test("collapses duplicate cuts", () => {
		const elements = [
			{ startTime: 0, duration: 600_000, transitionOut: {} },
			{ startTime: 600_000, duration: 0, transitionOut: {} },
		];

		expect(transitionCutTicks({ elements })).toEqual([600_000]);
	});

	test("returns an empty array when there are no transitions", () => {
		expect(transitionCutTicks({ elements: [] })).toEqual([]);
	});

	test("does not mutate the input array", () => {
		const elements = [
			{ startTime: 1_200_000, duration: 600_000, transitionOut: {} },
			{ startTime: 0, duration: 1_200_000 },
		];
		const snapshot = elements.map((element) => ({ ...element }));

		transitionCutTicks({ elements });

		expect(elements).toEqual(snapshot);
		expect(elements).toHaveLength(2);
	});
});

describe("transitionJumpTarget", () => {
	const PER_SECOND = 120_000;
	const elements = [
		{ startTime: 0, duration: 10 * PER_SECOND, transitionOut: {} },
		{ startTime: 10 * PER_SECOND, duration: 5 * PER_SECOND },
		{ startTime: 15 * PER_SECOND, duration: 5 * PER_SECOND, transitionOut: {} },
	];

	test("jumps forward to the next transition cut", () => {
		expect(
			transitionJumpTarget({ elements, currentTicks: 0, direction: "next" }),
		).toBe(1_200_000);
	});

	test("jumps forward from one cut to the next", () => {
		expect(
			transitionJumpTarget({
				elements,
				currentTicks: 1_200_000,
				direction: "next",
			}),
		).toBe(2_400_000);
	});

	test("returns null when there is no transition after the last cut", () => {
		expect(
			transitionJumpTarget({
				elements,
				currentTicks: 2_400_000,
				direction: "next",
			}),
		).toBeNull();
	});

	test("jumps back to the previous transition cut", () => {
		expect(
			transitionJumpTarget({
				elements,
				currentTicks: 2_400_000,
				direction: "previous",
			}),
		).toBe(1_200_000);
	});

	test("returns null when there is no transition before the first cut", () => {
		expect(
			transitionJumpTarget({
				elements,
				currentTicks: 0,
				direction: "previous",
			}),
		).toBeNull();
	});

	test("returns null when there are no transitions", () => {
		expect(
			transitionJumpTarget({
				elements: [
					{ startTime: 0, duration: 10 * PER_SECOND },
					{ startTime: 10 * PER_SECOND, duration: 5 * PER_SECOND },
				],
				currentTicks: 0,
				direction: "next",
			}),
		).toBeNull();
	});
});

describe("transition bookmark constants", () => {
	test("names and colours transition bookmarks", () => {
		expect(TRANSITION_BOOKMARK_NOTE).toBe("Transition");
		expect(TRANSITION_BOOKMARK_COLOR).toBe("#F472B6");
	});
});

describe("isTransitionBookmark", () => {
	test("matches the transition bookmark note", () => {
		expect(isTransitionBookmark({ note: "Transition" })).toBe(true);
	});

	test("rejects the clip bookmark note", () => {
		expect(isTransitionBookmark({ note: "Clip" })).toBe(false);
	});

	test("rejects a missing note", () => {
		expect(isTransitionBookmark({})).toBe(false);
	});

	test("is case sensitive", () => {
		expect(isTransitionBookmark({ note: "transition" })).toBe(false);
	});
});
