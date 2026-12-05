import { describe, expect, test } from "bun:test";
import {
	appliedToAllLabel,
	transitionCount,
	transitionCountLabel,
} from "../count";

describe("transitionCount", () => {
	test("counts only elements with a transitionOut", () => {
		const count = transitionCount({
			elements: [
				{},
				{ transitionOut: {} },
				{ transitionOut: undefined },
				{ transitionOut: {} },
			],
		});

		expect(count).toBe(2);
	});

	test("returns zero for an empty track", () => {
		expect(transitionCount({ elements: [] })).toBe(0);
	});
});

describe("transitionCountLabel", () => {
	test("describes zero transitions", () => {
		expect(transitionCountLabel({ count: 0 })).toBe(
			"No transitions on the main track yet.",
		);
	});

	test("describes a single transition", () => {
		expect(transitionCountLabel({ count: 1 })).toBe(
			"1 transition on the main track.",
		);
	});

	test("describes several transitions", () => {
		expect(transitionCountLabel({ count: 3 })).toBe(
			"3 transitions on the main track.",
		);
	});
});

describe("appliedToAllLabel", () => {
	test("reports when no cut received the transition", () => {
		expect(appliedToAllLabel({ count: 0, presetName: "Fade" })).toBe(
			"Fade could not be added to any cut.",
		);
	});

	test("uses the singular for a single cut", () => {
		expect(appliedToAllLabel({ count: 1, presetName: "Fade" })).toBe(
			"Fade added to 1 cut.",
		);
	});

	test("uses the plural for several cuts", () => {
		expect(appliedToAllLabel({ count: 3, presetName: "Crossfade" })).toBe(
			"Crossfade added to 3 cuts.",
		);
	});
});
