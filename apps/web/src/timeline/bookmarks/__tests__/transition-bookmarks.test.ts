import { describe, expect, test } from "bun:test";
import {
	TRANSITION_BOOKMARK_COLOR,
	TRANSITION_BOOKMARK_NOTE,
	transitionCutTicks,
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

describe("transition bookmark constants", () => {
	test("names and colours transition bookmarks", () => {
		expect(TRANSITION_BOOKMARK_NOTE).toBe("Transition");
		expect(TRANSITION_BOOKMARK_COLOR).toBe("#F472B6");
	});
});
