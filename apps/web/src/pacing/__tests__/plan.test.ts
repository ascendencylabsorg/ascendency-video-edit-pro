import { expect, test } from "bun:test";
import { planPacing, shotLengths, summary } from "@/pacing/plan";

test("shot lengths run between 0, each cut and the end", () => {
	expect(shotLengths({ cuts: [2, 5], duration: 9 })).toEqual([2, 3, 4]);
});

test("a shot shorter than 0.2 s is added to the shot before it", () => {
	const shots = shotLengths({ cuts: [2, 2.1, 5], duration: 9 });

	expect(shots).toHaveLength(3);
	expect(shots[0]).toBeCloseTo(2.1, 3);
	expect(shots[1]).toBeCloseTo(2.9, 3);
	expect(shots[2]).toBeCloseTo(4, 3);
});

test("a short first shot is added to the shot after it", () => {
	expect(shotLengths({ cuts: [0.1, 4], duration: 6 })).toEqual([4, 2]);
});

test("planPacing cycles through the clips from the front of each one", () => {
	expect(
		planPacing({
			shots: [2, 3, 4],
			clips: [
				{ id: "a", duration: 10 },
				{ id: "b", duration: 2.5 },
			],
		}),
	).toEqual([
		{ clipId: "a", duration: 2 },
		{ clipId: "b", duration: 2.5 },
		{ clipId: "a", duration: 4 },
	]);
});

test("nothing to plan from gives an empty plan", () => {
	expect(planPacing({ shots: [], clips: [{ id: "a", duration: 10 }] })).toEqual(
		[],
	);
	expect(planPacing({ shots: [2], clips: [] })).toEqual([]);
});

test("summary counts the shots and averages their length", () => {
	expect(summary({ shots: [2, 3, 4] })).toEqual({ count: 3, average: 3 });
});
