import { describe, expect, test } from "bun:test";
import { transitionCount, transitionCountLabel } from "../count";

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
