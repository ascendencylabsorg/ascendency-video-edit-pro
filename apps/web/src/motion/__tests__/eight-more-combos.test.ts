import { describe, expect, test } from "bun:test";
import type { MotionPath, MotionPlan, RestingValues } from "../plan";
import { COMBO_PRESETS, type ComboPresetId, planCombo } from "../combo";

const CLIP = 480_000; // 4 s

const CANVAS = { width: 1920, height: 1080 };

const RESTING: RestingValues = {
	positionX: 10,
	positionY: -20,
	scaleX: 1,
	scaleY: 1,
	rotate: 0,
	opacity: 1,
};

const planFor = (preset: ComboPresetId): MotionPlan[] =>
	planCombo({
		preset,
		durationTicks: CLIP,
		resting: RESTING,
		canvasSize: CANVAS,
	});

const planOf = ({
	plans,
	path,
}: {
	plans: MotionPlan[];
	path: MotionPath;
}): MotionPlan => {
	const found = plans.find((plan) => plan.path === path);
	if (!found) throw new Error(`no plan for ${path}`);
	return found;
};

const valuesOf = ({ plans, path }: { plans: MotionPlan[]; path: MotionPath }) =>
	planOf({ plans, path }).keys.map((key) => key.value);

const timesOf = ({ plans, path }: { plans: MotionPlan[]; path: MotionPath }) =>
	planOf({ plans, path }).keys.map((key) => key.time);

describe("the eight more combo presets", () => {
	test("adds them after slide through, in order", () => {
		expect(COMBO_PRESETS.length).toBe(16);
		expect(COMBO_PRESETS.slice(8).map((preset) => preset.id)).toEqual([
			"fade-in-out",
			"zoom-through",
			"slide-up-through",
			"pop-in-out",
			"squeeze-in-out",
			"drift",
			"heartbeat",
			"diagonal-through",
		]);
	});

	test("fade in-out holds opaque through the middle", () => {
		const plans = planFor("fade-in-out");

		expect(valuesOf({ plans, path: "opacity" })).toEqual([0, 1, 1, 0]);
	});

	test("zoom through pulls back, settles, then pushes past rest", () => {
		const plans = planFor("zoom-through");

		for (const path of ["transform.scaleX", "transform.scaleY"] as const) {
			expect(valuesOf({ plans, path })).toEqual([0.8, 1, 1, 1.2]);
		}
		expect(valuesOf({ plans, path: "opacity" })).toEqual([0, 1, 1, 0]);
	});

	test("slide up through enters from below and leaves above", () => {
		const plans = planFor("slide-up-through");

		expect(valuesOf({ plans, path: "transform.positionY" })).toEqual([
			304, -20, -20, -344,
		]);
	});

	test("pop in-out overshoots on the way in and out", () => {
		const plans = planFor("pop-in-out");

		for (const path of ["transform.scaleX", "transform.scaleY"] as const) {
			expect(valuesOf({ plans, path })).toEqual([0.3, 1.1, 1, 1, 1.1, 0.3]);
		}
	});

	test("squeeze in-out flattens at both ends and fades", () => {
		const plans = planFor("squeeze-in-out");

		expect(valuesOf({ plans, path: "transform.scaleX" })).toEqual([
			0.1, 1, 1, 0.1,
		]);
		expect(valuesOf({ plans, path: "opacity" })).toEqual([0, 1, 1, 0]);
	});

	test("drift wanders across the canvas over the whole clip", () => {
		const plans = planFor("drift");

		expect(valuesOf({ plans, path: "transform.positionX" })).toEqual([
			-86, 106,
		]);
	});

	test("heartbeat beats twice before resting", () => {
		const plans = planFor("heartbeat");

		for (const path of ["transform.scaleX", "transform.scaleY"] as const) {
			expect(valuesOf({ plans, path })).toEqual([1, 1.12, 1, 1.12, 1, 1]);
		}
	});

	test("diagonal through travels corner to corner", () => {
		const plans = planFor("diagonal-through");

		expect(valuesOf({ plans, path: "transform.positionX" })).toEqual([
			-566, 10, 10, 586,
		]);
		expect(valuesOf({ plans, path: "transform.positionY" })).toEqual([
			-344, -20, -20, 304,
		]);
	});

	test("every new preset spans the whole 4 s clip with increasing times", () => {
		const ids = COMBO_PRESETS.slice(8).map((preset) => preset.id);

		for (const preset of ids) {
			const plans = planFor(preset);
			expect(plans.length).toBeGreaterThan(0);

			for (const plan of plans) {
				expect(plan.keys[0]?.time).toBe(0);
				expect(plan.keys[plan.keys.length - 1]?.time).toBe(CLIP);

				let previous = -1;
				for (const key of plan.keys) {
					expect(Number.isInteger(key.time)).toBe(true);
					expect(key.time).toBeGreaterThan(previous);
					previous = key.time;
				}
			}
		}
	});

	test("the four pose moves keep their exact key times", () => {
		expect(timesOf({ plans: planFor("fade-in-out"), path: "opacity" })).toEqual(
			[0, 120_000, 360_000, CLIP],
		);
		expect(
			timesOf({ plans: planFor("zoom-through"), path: "transform.scaleX" }),
		).toEqual([0, 144_000, 336_000, CLIP]);
		expect(
			timesOf({
				plans: planFor("slide-up-through"),
				path: "transform.positionY",
			}),
		).toEqual([0, 144_000, 336_000, CLIP]);
		expect(
			timesOf({
				plans: planFor("pop-in-out"),
				path: "transform.scaleX",
			}),
		).toEqual([0, 96_000, 144_000, 336_000, 384_000, CLIP]);
		expect(
			timesOf({ plans: planFor("squeeze-in-out"), path: "transform.scaleX" }),
		).toEqual([0, 144_000, 336_000, CLIP]);
		expect(
			timesOf({ plans: planFor("drift"), path: "transform.positionX" }),
		).toEqual([0, CLIP]);
		expect(
			timesOf({ plans: planFor("heartbeat"), path: "transform.scaleX" }),
		).toEqual([0, 72_000, 144_000, 216_000, 288_000, CLIP]);
		expect(
			timesOf({
				plans: planFor("diagonal-through"),
				path: "transform.positionX",
			}),
		).toEqual([0, 144_000, 336_000, CLIP]);
	});
});
