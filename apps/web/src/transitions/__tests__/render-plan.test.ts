import { describe, expect, test } from "bun:test";
/* eslint-disable opencut/prefer-object-params -- test fixtures read best with positional shorthand. */
import type { MediaTime } from "@/wasm";
import {
	activityRanges,
	findActiveTransition,
	isClipVisibleAt,
	type MainClip,
	sourceTimeAt,
	transitionWindows,
} from "../render-plan";
import type { Transition } from "../types";

const S = 120_000;
// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- MediaTime is a plain number at runtime.
const mt = (value: number): MediaTime => value as MediaTime;

const transition = (
	durationSec: number,
	isOverlap = false,
	presetId = "fade",
): Transition => ({
	id: `${presetId}-${durationSec}-${isOverlap ? "overlap" : "cut"}`,
	presetId,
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

const ab = (): MainClip[] => [
	clip("A", 0, 10, transition(1)),
	clip("B", 10, 10),
];

describe("findActiveTransition", () => {
	test("non-overlap window is A's last half second into B's first", () => {
		const clips = ab();

		const at95 = findActiveTransition(clips, 9.5 * S);
		expect(at95?.fromId).toBe("A");
		expect(at95?.toId).toBe("B");
		expect(at95?.presetId).toBe("fade");
		expect(at95?.progress).toBe(0);
		expect(at95?.fromClipTime).toBe(mt(9.5 * S));
		expect(at95?.toClipTime).toBe(mt(-0.5 * S));
		expect(at95?.windowStart).toBe(mt(9.5 * S));
		expect(at95?.windowEnd).toBe(mt(10.5 * S));

		expect(findActiveTransition(clips, 9.75 * S)?.progress).toBe(0.25);
		expect(findActiveTransition(clips, 10.25 * S)?.progress).toBe(0.75);

		// End is exclusive: the to-clip owns the frame at 10.5 s.
		expect(findActiveTransition(clips, 10.5 * S)).toBeNull();
		expect(findActiveTransition(clips, 9.4 * S)).toBeNull();
	});

	test("overlap window is exactly the overlap region", () => {
		const clips = [clip("A", 0, 10, transition(1, true)), clip("B", 9, 10)];

		expect(transitionWindows(clips)).toEqual([
			{ fromId: "A", toId: "B", start: mt(9 * S), end: mt(10 * S) },
		]);

		expect(findActiveTransition(clips, 9 * S)?.progress).toBe(0);

		const mid = findActiveTransition(clips, 9.5 * S);
		expect(mid?.progress).toBe(0.5);
		expect(mid?.toClipTime).toBe(mt(0.5 * S));
	});

	test("a one-tick gap is not adjacent", () => {
		const clips = [clip("A", 0, 10, transition(1)), clip("B", 10, 10)];
		const gapped = [
			{ ...clips[0], startTime: mt(0) },
			{ ...clips[1], startTime: mt(10 * S + 1) },
		];

		expect(transitionWindows(gapped)).toEqual([]);
		for (const sec of [9.5, 10, 10.5]) {
			expect(findActiveTransition(gapped, sec * S)).toBeNull();
		}
	});

	test("chained two-second windows do not overlap and switch cleanly", () => {
		const clips = [
			clip("A", 0, 10, transition(2)),
			clip("B", 10, 4, transition(2)),
			clip("C", 14, 10),
		];

		expect(transitionWindows(clips)).toEqual([
			{ fromId: "A", toId: "B", start: mt(9 * S), end: mt(11 * S) },
			{ fromId: "B", toId: "C", start: mt(13 * S), end: mt(15 * S) },
		]);

		const at13 = findActiveTransition(clips, 13 * S);
		expect(at13?.fromId).toBe("B");
		expect(at13?.toId).toBe("C");
		expect(at13?.progress).toBe(0);
	});

	test("unsorted input behaves the same and is not mutated", () => {
		const sorted = ab();
		const shuffled = [sorted[1], sorted[0]] as MainClip[];
		const snapshot = JSON.stringify(shuffled);
		const order = shuffled.map((entry) => entry.id);

		const expected = findActiveTransition(sorted, 9.75 * S);
		expect(findActiveTransition(shuffled, 9.75 * S)).toEqual(expected);
		expect(transitionWindows(shuffled)).toEqual(transitionWindows(sorted));

		expect(shuffled.map((entry) => entry.id)).toEqual(order);
		expect(JSON.stringify(shuffled)).toBe(snapshot);
	});
});

describe("sourceTimeAt", () => {
	test("negative clip time uses the handle before the in-point", () => {
		expect(sourceTimeAt({ clipTime: -0.5 * S, trimStart: 2 * S })).toBe(
			1.5 * S,
		);
	});

	test("a missing handle holds the first frame", () => {
		expect(sourceTimeAt({ clipTime: -0.5 * S, trimStart: 0.2 * S })).toBe(0);
	});

	test("a known source duration holds the last frame", () => {
		expect(
			sourceTimeAt({
				clipTime: 12 * S,
				trimStart: 0,
				sourceDuration: 10 * S,
			}),
		).toBe(10 * S - 1);
	});

	test("positive clip time is retimed after the in-point only", () => {
		expect(
			sourceTimeAt({
				clipTime: 1 * S,
				trimStart: 1 * S,
				retimeSourceTime: (value) => 2 * value,
			}),
		).toBe(3 * S);
	});
});

describe("activityRanges", () => {
	test("a fade widens the outgoing end and the incoming start", () => {
		const ranges = activityRanges(ab());

		expect(ranges.get("A")).toEqual({ activeStart: 0, activeEnd: 10.5 * S });
		expect(ranges.get("B")).toEqual({
			activeStart: 9.5 * S,
			activeEnd: 20 * S,
		});
	});

	test("clips without transitions keep their own spans", () => {
		const ranges = activityRanges([clip("A", 0, 10), clip("B", 12, 5)]);

		expect(ranges.get("A")).toEqual({ activeStart: 0, activeEnd: 10 * S });
		expect(ranges.get("B")).toEqual({ activeStart: 12 * S, activeEnd: 17 * S });
	});

	test("a chain extends the middle clip on both sides", () => {
		const ranges = activityRanges([
			clip("A", 0, 10, transition(2)),
			clip("B", 10, 4, transition(2)),
			clip("C", 14, 10),
		]);

		expect(ranges.get("A")).toEqual({ activeStart: 0, activeEnd: 11 * S });
		expect(ranges.get("B")).toEqual({ activeStart: 9 * S, activeEnd: 15 * S });
		expect(ranges.get("C")).toEqual({ activeStart: 13 * S, activeEnd: 24 * S });
	});

	test("a pair that is not adjacent leaves both spans alone", () => {
		const ranges = activityRanges([
			clip("A", 0, 10, transition(1)),
			{ ...clip("B", 10, 10), startTime: mt(10 * S + 1) },
		]);

		expect(ranges.get("A")).toEqual({ activeStart: 0, activeEnd: 10 * S });
		expect(ranges.get("B")).toEqual({
			activeStart: 10 * S + 1,
			activeEnd: 20 * S + 1,
		});
	});
});

describe("isClipVisibleAt", () => {
	test("both sides stay visible across the window, not past it", () => {
		const a = clip("A", 0, 10, transition(1));
		const b = clip("B", 10, 10);
		const windows = transitionWindows([a, b]);

		expect(isClipVisibleAt(b, 9.6 * S, windows)).toBe(true);
		expect(isClipVisibleAt(b, 9.4 * S, windows)).toBe(false);
		expect(isClipVisibleAt(a, 10.4 * S, windows)).toBe(true);
		expect(isClipVisibleAt(a, 10.5 * S, windows)).toBe(false);
	});
});
