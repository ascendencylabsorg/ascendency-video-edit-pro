import { describe, expect, test } from "bun:test";
import {
	MOTION_LENGTH_SECONDS,
	TICKS_PER_SECOND,
	formatMotionSeconds,
	motionLengthHint,
	motionTicksForLength,
} from "../length";
import type { MotionPath, MotionPlan, RestingValues } from "../plan";
import { planMotion } from "../plan";
import type { MotionPhase, MotionPresetId } from "../presets";

const planFor = ({
	presetId,
	phase,
	elementDuration,
	motionTicks,
	resting,
	canvas,
}: {
	presetId: MotionPresetId;
	phase: MotionPhase;
	elementDuration: number;
	motionTicks?: number;
	resting?: RestingValues;
	canvas?: { width: number; height: number };
}): MotionPlan[] =>
	planMotion({
		presetId,
		phase,
		elementDuration,
		motionTicks,
		resting: resting ?? {
			positionX: 0,
			positionY: 0,
			scaleX: 1,
			scaleY: 1,
			rotate: 0,
			opacity: 1,
		},
		canvas: canvas ?? { width: 1920, height: 1080 },
	});

/** The key times of one path in a plan, the same shape plan.test.ts reads. */
const timesOf = ({
	plans,
	path,
}: {
	plans: MotionPlan[];
	path: MotionPath;
}) => {
	const plan = plans.find((candidate) => candidate.path === path);
	if (!plan) throw new Error(`no plan for ${path}`);
	return plan.keys.map((key) => key.time);
};

describe("MOTION_LENGTH_SECONDS", () => {
	test("lists the lengths the picker offers", () => {
		expect(MOTION_LENGTH_SECONDS).toEqual([0.3, 0.5, 1, 1.5, 2]);
	});
});

describe("motionTicksForLength", () => {
	test("converts seconds to MediaTime ticks", () => {
		expect(motionTicksForLength({ seconds: 0.5 })).toBe(0.5 * TICKS_PER_SECOND);
		expect(motionTicksForLength({ seconds: 2 })).toBe(2 * TICKS_PER_SECOND);
	});

	test("rejects lengths that are not a positive finite number", () => {
		expect(() => motionTicksForLength({ seconds: 0 })).toThrow(RangeError);
		expect(() => motionTicksForLength({ seconds: -1 })).toThrow(RangeError);
		expect(() => motionTicksForLength({ seconds: Number.NaN })).toThrow(
			RangeError,
		);
	});
});

describe("formatMotionSeconds", () => {
	test("drops the decimal on whole seconds and keeps one otherwise", () => {
		expect(formatMotionSeconds({ seconds: 0.3 })).toBe("0.3");
		expect(formatMotionSeconds({ seconds: 1 })).toBe("1");
		expect(formatMotionSeconds({ seconds: 1.5 })).toBe("1.5");
	});
});

describe("motionLengthHint", () => {
	test("says which end of the clip the animation plays over", () => {
		expect(motionLengthHint({ seconds: 0.5, phase: "in" })).toBe(
			"Plays over the first 0.5 s of the clip.",
		);
		expect(motionLengthHint({ seconds: 0.5, phase: "out" })).toBe(
			"Plays over the last 0.5 s of the clip.",
		);
	});
});

describe("planMotion with a chosen length", () => {
	test("a 2 s animation on a 1 s clip is clamped to the whole clip", () => {
		const clip = TICKS_PER_SECOND;
		const plans = planFor({
			presetId: "fade",
			phase: "in",
			elementDuration: clip,
			motionTicks: motionTicksForLength({ seconds: 2 }),
		});

		expect(timesOf({ plans, path: "opacity" })).toEqual([0, clip]);
	});

	test("a 2 s animation on a 1 s clip ends exactly at the clip end", () => {
		const clip = TICKS_PER_SECOND;
		const plans = planFor({
			presetId: "fade",
			phase: "out",
			elementDuration: clip,
			motionTicks: motionTicksForLength({ seconds: 2 }),
		});

		expect(timesOf({ plans, path: "opacity" })).toEqual([0, clip]);
	});

	test("a shorter length only covers that much of a longer clip", () => {
		const clip = 4 * TICKS_PER_SECOND;
		const plans = planFor({
			presetId: "fade",
			phase: "in",
			elementDuration: clip,
			motionTicks: motionTicksForLength({ seconds: 1.5 }),
		});

		expect(timesOf({ plans, path: "opacity" })).toEqual([
			0,
			1.5 * TICKS_PER_SECOND,
		]);
	});
});
