import { describe, expect, test } from "bun:test";
/* eslint-disable opencut/prefer-object-params -- test fixtures read best with positional shorthand. */
import type { MediaTime } from "@/wasm";
import { type MainClip } from "../render-plan";
import { findTargetCut } from "../target-cut";
import type { Transition } from "../types";

const S = 120_000;
// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- MediaTime is a plain number at runtime.
const mt = (value: number): MediaTime => value as MediaTime;

const transition = (
	durationSec: number,
	isOverlap = false,
): Transition => ({
	id: `fade-${durationSec}-${isOverlap ? "overlap" : "cut"}`,
	presetId: "fade",
	duration: mt(durationSec * S),
	isOverlap,
});

const clip = (
	id: string,
	startSec: number,
	durationSec: number,
	transitionOut?: Transition,
): MainClip => ({
	id,
	startTime: mt(startSec * S),
	duration: mt(durationSec * S),
	transitionOut,
});

const three = (): MainClip[] => [
	clip("A", 0, 10),
	clip("B", 10, 10),
	clip("C", 20, 10),
];

describe("findTargetCut", () => {
	test("a playhead in the first clip targets the cut at its end", () => {
		expect(findTargetCut(three(), 9 * S)).toEqual({ elementId: "A" });
	});

	test("a playhead nearer the later cut targets that pair", () => {
		expect(findTargetCut(three(), 16 * S)).toEqual({ elementId: "B" });
	});

	test("a tie between two cuts goes to the earlier one", () => {
		expect(findTargetCut(three(), 15 * S)).toEqual({ elementId: "A" });
	});

	test("a single clip has no cut", () => {
		expect(findTargetCut([clip("A", 0, 10)], 5 * S)).toBeNull();
	});

	test("a gap means the pair is not a cut", () => {
		const gapped = [clip("A", 0, 10), clip("B", 11, 10)];

		expect(findTargetCut(gapped, 10.5 * S)).toBeNull();
	});

	test("a playhead inside an existing window targets that window's FROM clip", () => {
		// A four-second window spans 8-12 s while the cuts sit at 10 s and 11 s.
		const clips = [
			clip("A", 0, 10, transition(4)),
			clip("B", 10, 1),
			clip("C", 11, 10),
		];

		// 10.8 s is nearest B->C's cut at 11 s, but A->B's window owns it.
		expect(findTargetCut(clips, 10.8 * S)).toEqual({ elementId: "A" });
		// The window's end is exclusive, so the nearest cut wins again.
		expect(findTargetCut(clips, 12 * S)).toEqual({ elementId: "B" });
	});

	test("an overlap transition windows on the overlap region", () => {
		const clips = [clip("A", 0, 10, transition(2, true)), clip("B", 8, 10)];

		expect(findTargetCut(clips, 8.5 * S)).toEqual({ elementId: "A" });
	});

	test("unsorted input behaves the same and is not mutated", () => {
		const sorted = three();
		const shuffled = [sorted[2], sorted[0], sorted[1]] as MainClip[];
		const snapshot = JSON.stringify(shuffled);
		const order = shuffled.map((entry) => entry.id);

		expect(findTargetCut(shuffled, 16 * S)).toEqual(
			findTargetCut(sorted, 16 * S),
		);

		expect(shuffled.map((entry) => entry.id)).toEqual(order);
		expect(JSON.stringify(shuffled)).toBe(snapshot);
	});
});
