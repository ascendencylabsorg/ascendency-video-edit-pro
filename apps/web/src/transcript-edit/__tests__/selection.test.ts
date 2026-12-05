import { describe, expect, test } from "bun:test";
import { invertSelection } from "../selection";

describe("invertSelection", () => {
	test("returns the indices that are not deleted", () => {
		expect(
			[...invertSelection({ count: 5, deleted: new Set([1, 3]) })].sort(
				(left, right) => left - right,
			),
		).toEqual([0, 2, 4]);
	});

	test("selects every index when nothing is deleted", () => {
		expect(
			[...invertSelection({ count: 3, deleted: new Set() })].sort(
				(left, right) => left - right,
			),
		).toEqual([0, 1, 2]);
	});

	test("selects nothing when every index is deleted", () => {
		expect(invertSelection({ count: 3, deleted: new Set([0, 1, 2]) }).size).toBe(
			0,
		);
	});

	test("ignores deleted indices outside the range", () => {
		expect(
			[...invertSelection({ count: 2, deleted: new Set([7]) })].sort(
				(left, right) => left - right,
			),
		).toEqual([0, 1]);
	});

	test("returns an empty set when there are no words", () => {
		expect(invertSelection({ count: 0, deleted: new Set() }).size).toBe(0);
	});

	test("does not mutate the input and returns a different object", () => {
		const deleted = new Set([1, 3]);
		const result = invertSelection({ count: 5, deleted });

		expect(deleted).toEqual(new Set([1, 3]));
		expect(result).not.toBe(deleted);
	});
});
