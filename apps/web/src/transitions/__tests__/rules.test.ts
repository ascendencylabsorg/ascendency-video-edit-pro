import { describe, expect, test } from "bun:test";
import type { MediaTime } from "@/wasm";
import {
	areAdjacent,
	applyToAll,
	clampTyped,
	defaultDuration,
	layoutStarts,
	maxDuration,
	progressAt,
	REFUSE_BELOW,
	resetDuration,
	SMALL_DEFAULT,
	stepDuration,
	MIN_DURATION,
	MAX_CAP,
	TRANSITION_MESSAGES,
	type TransitionRefusal,
	transitionWindow,
	totalLength,
} from "../index";

const SEC = 120_000;
// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- MediaTime is a plain number at runtime.
const mt = (value: number): MediaTime => value as MediaTime;
const tenSeconds = mt(10 * SEC);
const oneSecond = mt(SEC);
const asTicks = (value: MediaTime | { refused: TransitionRefusal }): number =>
	typeof value === "number" ? value : Number.NaN;

describe("TRANSITION_MESSAGES", () => {
	test("covers both refusals", () => {
		expect(TRANSITION_MESSAGES["not-adjacent"]).toBe(
			"Transition can only be added between two clips.",
		);
		expect(TRANSITION_MESSAGES["too-short"]).toBe(
			"Can't add transition. The clip is too short.",
		);
	});
});

describe("maxDuration and defaultDuration", () => {
	test("two 10 s clips allow 5 s and default to the preset", () => {
		const tenth = mt(10 * SEC);
		expect(asTicks(maxDuration(tenth, tenth))).toBe(600_000);
		expect(asTicks(MAX_CAP)).toBe(600_000);
		expect(asTicks(defaultDuration(tenth, tenth, mt(60_000)))).toBe(60_000);
	});

	test("8 s against 30 s is capped at half the shorter clip", () => {
		const eight = mt(8 * SEC);
		const thirty = mt(30 * SEC);
		expect(asTicks(maxDuration(eight, thirty))).toBe(480_000);
		expect(asTicks(clampTyped(99, eight, thirty))).toBe(480_000);
	});

	test("short clips get the small default or a refusal", () => {
		const sixTenths = mt(72_000);
		const fifteenHundredths = mt(18_000);
		expect(asTicks(defaultDuration(tenSeconds, sixTenths, oneSecond))).toBe(
			12_000,
		);
		expect(asTicks(SMALL_DEFAULT)).toBe(12_000);
		expect(asTicks(REFUSE_BELOW)).toBe(24_000);
		expect(defaultDuration(tenSeconds, fifteenHundredths, oneSecond)).toEqual({
			refused: "too-short",
		});
	});

	test("resetDuration mirrors defaultDuration", () => {
		expect(asTicks(resetDuration(tenSeconds, tenSeconds, oneSecond))).toBe(
			120_000,
		);
	});
});

describe("clampTyped", () => {
	const a = mt(10 * SEC);
	const b = mt(10 * SEC);

	test("rounds to one decimal place of seconds", () => {
		expect(asTicks(clampTyped(1.27, a, b))).toBe(156_000);
		expect(asTicks(clampTyped(1.33, a, b))).toBe(156_000);
	});

	test("clamps to the minimum duration", () => {
		expect(asTicks(MIN_DURATION)).toBe(12_000);
		expect(asTicks(clampTyped(0, a, b))).toBe(12_000);
		expect(asTicks(clampTyped(Number.NaN, a, b))).toBe(12_000);
		expect(asTicks(clampTyped(-3, a, b))).toBe(12_000);
	});

	test("clamps to the clip maximum", () => {
		expect(asTicks(clampTyped(99, a, b))).toBe(600_000);
	});
});

describe("layoutStarts and totalLength", () => {
	test("non-overlap transition leaves a gap", () => {
		const input = [
			{
				duration: tenSeconds,
				transitionOut: { duration: oneSecond, isOverlap: false },
			},
			{ duration: tenSeconds },
		];
		expect(layoutStarts(input).map(asTicks)).toEqual([0, 1_200_000]);
		expect(asTicks(totalLength(input))).toBe(2_400_000);
	});

	test("overlap transition pulls the next clip earlier", () => {
		const input = [
			{
				duration: tenSeconds,
				transitionOut: { duration: oneSecond, isOverlap: true },
			},
			{ duration: tenSeconds },
		];
		expect(layoutStarts(input).map(asTicks)).toEqual([0, 1_080_000]);
		expect(asTicks(totalLength(input))).toBe(2_280_000);
	});

	test("a transition on the last clip is ignored", () => {
		const input = [
			{ duration: tenSeconds },
			{
				duration: tenSeconds,
				transitionOut: { duration: oneSecond, isOverlap: true },
			},
		];
		expect(layoutStarts(input).map(asTicks)).toEqual([0, 1_200_000]);
		expect(asTicks(totalLength(input))).toBe(2_400_000);
		expect(
			layoutStarts([{ duration: tenSeconds }, { duration: tenSeconds }]).map(
				asTicks,
			),
		).toEqual([0, 1_200_000]);
	});

	test("empty list has zero length", () => {
		expect(asTicks(totalLength([]))).toBe(0);
	});
});

describe("transitionWindow and progressAt", () => {
	const cut = mt(10 * SEC);
	const duration = mt(SEC);

	test("window straddles the cut", () => {
		const window = transitionWindow(cut, duration);
		expect({ start: asTicks(window.start), end: asTicks(window.end) }).toEqual({
			start: 1_140_000,
			end: 1_260_000,
		});
	});

	test("progress runs 0 to 1 and is null outside", () => {
		expect(progressAt(mt(1_140_000), cut, duration)).toBe(0);
		expect(progressAt(mt(1_170_000), cut, duration)).toBe(0.25);
		expect(progressAt(mt(1_260_000), cut, duration)).toBe(1);
		expect(progressAt(mt(1_128_000), cut, duration)).toBeNull();
		expect(progressAt(mt(1_272_000), cut, duration)).toBeNull();
	});

	test("zero duration has no progress", () => {
		const zero = mt(0);
		expect(progressAt(cut, cut, zero)).toBeNull();
	});
});

describe("applyToAll", () => {
	test("caps each transition and skips too-short pairs", () => {
		const before = [
			{ duration: tenSeconds },
			{ duration: mt(8 * SEC) },
			{ duration: mt(30 * SEC) },
			{ duration: mt(12_000) },
		];
		const snapshot = structuredClone(before);

		const result = applyToAll(
			before,
			{
				defaultDuration: mt(60_000),
				isOverlap: false,
				presetId: "crossfade",
			},
			mt(5 * SEC),
		);

		expect(result).not.toBe(before);
		const durations = result.map((clip) => clip.transitionOut?.duration);
		expect(durations.map((d) => (d === undefined ? null : asTicks(d)))).toEqual(
			[480_000, 480_000, null, null],
		);
		expect(result[2]?.transitionOut).toBeUndefined();
		expect(result[3]?.transitionOut).toBeUndefined();
		expect(result[0]?.transitionOut?.presetId).toBe("crossfade");
		expect(result[0]?.transitionOut?.isOverlap).toBe(false);
		expect(before).toEqual(snapshot);
		expect(result[0]).not.toBe(before[0]);
	});

	test("clears stale transitions on too-short pairs and the last clip", () => {
		const before = [
			{
				duration: tenSeconds,
				transitionOut: { duration: oneSecond, isOverlap: true },
			},
			{
				duration: mt(12_000),
				transitionOut: { duration: oneSecond, isOverlap: true },
			},
		];

		const result = applyToAll(
			before,
			{ defaultDuration: oneSecond, isOverlap: false, presetId: "wipe" },
			oneSecond,
		);

		expect(result).toEqual([
			{ duration: tenSeconds },
			{ duration: mt(12_000) },
		]);
		expect(before[0]?.transitionOut).toEqual({
			duration: oneSecond,
			isOverlap: true,
		});
	});

	test("result covers every input field", () => {
		const before = [{ duration: tenSeconds }, { duration: tenSeconds }];
		const result = applyToAll(
			before,
			{ defaultDuration: oneSecond, isOverlap: true, presetId: "wipe" },
			oneSecond,
		);
		expect(result[0]).toEqual({
			duration: tenSeconds,
			transitionOut: {
				presetId: "wipe",
				duration: oneSecond,
				isOverlap: true,
			},
		});
		expect(result[1]).toEqual({ duration: tenSeconds });
		expect(layoutStarts(result).map(asTicks)).toEqual([0, 1_080_000]);
	});
});

describe("areAdjacent", () => {
	const a = { startTime: mt(0), duration: tenSeconds };
	const abutting = {
		startTime: mt(1_200_000),
		duration: tenSeconds,
	};
	const gapped = {
		startTime: mt(1_200_001),
		duration: tenSeconds,
	};
	const overlapped = {
		startTime: mt(1_080_000),
		duration: tenSeconds,
	};

	test("abutting clips are adjacent without a transition", () => {
		expect(areAdjacent(a, abutting)).toBe(true);
		expect(areAdjacent(a, gapped)).toBe(false);
		expect(areAdjacent(a, overlapped)).toBe(false);
	});

	test("overlap transition allows the shortened start", () => {
		const transitionOut = { duration: oneSecond, isOverlap: true };
		expect(areAdjacent(a, overlapped, transitionOut)).toBe(true);
		expect(areAdjacent(a, abutting, transitionOut)).toBe(true);
		expect(areAdjacent(a, gapped, transitionOut)).toBe(false);
	});

	test("non-overlap transition does not allow overlap", () => {
		const transitionOut = { duration: oneSecond, isOverlap: false };
		expect(areAdjacent(a, abutting, transitionOut)).toBe(true);
		expect(areAdjacent(a, overlapped, transitionOut)).toBe(false);
	});
});

describe("stepDuration", () => {
	const a = tenSeconds;
	const b = tenSeconds;

	test("steps by a tenth of a second", () => {
		expect(asTicks(stepDuration(mt(60_000), 1, a, b))).toBe(72_000);
	});

	test("never dips below the minimum", () => {
		expect(asTicks(stepDuration(MIN_DURATION, -1, a, b))).toBe(12_000);
	});

	test("never exceeds the maximum", () => {
		expect(asTicks(stepDuration(MAX_CAP, 1, a, b))).toBe(600_000);
	});
});

describe("maxDuration edge cases", () => {
	test("zero and one-tick clips allow no transition", () => {
		expect(asTicks(maxDuration(mt(0), tenSeconds))).toBe(0);
		const one = mt(1);
		expect(asTicks(maxDuration(one, one))).toBe(0);
	});
});
