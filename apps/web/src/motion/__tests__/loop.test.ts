import { describe, expect, test } from "bun:test";
import type { MotionPath, MotionPlan, RestingValues } from "../plan";
import {
	DEFAULT_LOOP_PERIOD_SECONDS,
	EASE_IN_OUT_SINE,
	LOOP_PRESETS,
	LOOP_PERIOD_SECONDS,
	LOOP_SCOPES,
	LOOP_SPEEDS,
	type LoopPresetId,
	loopPeriodTicks,
	planLoop,
} from "../loop";

const CLIP = 300_000; // 2.5 s

const RESTING: RestingValues = {
	positionX: 0,
	positionY: 0,
	scaleX: 1,
	scaleY: 1,
	rotate: 0,
	opacity: 1,
};

const planFor = ({
	presetId,
	elementDuration = CLIP,
	resting = RESTING,
	periodTicks,
}: {
	presetId: LoopPresetId;
	elementDuration?: number;
	resting?: RestingValues;
	periodTicks?: number;
}): MotionPlan[] =>
	planLoop({ presetId, elementDuration, resting, periodTicks });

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

const timesOf = ({ plans, path }: { plans: MotionPlan[]; path: MotionPath }) =>
	planOf({ plans, path }).keys.map((key) => key.time);

const valuesOf = ({ plans, path }: { plans: MotionPlan[]; path: MotionPath }) =>
	planOf({ plans, path }).keys.map((key) => key.value);

describe("loop presets", () => {
	test("lists the presets in the order the pickers show them", () => {
		expect(LOOP_PRESETS.map((preset) => preset.id)).toEqual([
			"pulse",
			"sway",
			"float",
			"wobble",
			"shake",
			"bounce",
			"breathe",
		]);
		expect(LOOP_PRESETS.map((preset) => preset.label)).toEqual([
			"Pulse",
			"Sway",
			"Float",
			"Wobble",
			"Shake",
			"Bounce",
			"Breathe",
		]);
	});

	test("ends with the shake, bounce and breathe presets", () => {
		expect(LOOP_PRESETS.slice(-3).map((preset) => preset.label)).toEqual([
			"Shake",
			"Bounce",
			"Breathe",
		]);
	});

	test("has the default period and easing curve", () => {
		expect(DEFAULT_LOOP_PERIOD_SECONDS).toBe(1);
		expect(EASE_IN_OUT_SINE).toEqual([0.37, 0, 0.63, 1]);
	});
});

describe("loop scopes", () => {
	test("lists the clip scope before the track scope", () => {
		expect(LOOP_SCOPES.map((scope) => scope.id)).toEqual(["clip", "track"]);
		expect(LOOP_SCOPES.map((scope) => scope.label)).toEqual([
			"This clip",
			"Every clip on this track",
		]);
	});
});

describe("loop speeds", () => {
	test("lists the speeds slowest to fastest", () => {
		expect(LOOP_SPEEDS.map((speed) => speed.id)).toEqual([
			"slow",
			"normal",
			"fast",
		]);
		expect(LOOP_SPEEDS.map((speed) => speed.label)).toEqual([
			"Slow",
			"Normal",
			"Fast",
		]);
		expect(LOOP_SPEEDS.map((speed) => speed.factor)).toEqual([2, 1, 0.5]);
	});

	test("normal keeps the preset period", () => {
		const pulseSeconds =
			LOOP_PERIOD_SECONDS.pulse ?? DEFAULT_LOOP_PERIOD_SECONDS;
		expect(loopPeriodTicks({ presetId: "pulse", speed: "normal" })).toBe(
			pulseSeconds * 120_000,
		);
		expect(loopPeriodTicks({ presetId: "pulse", speed: "normal" })).toBe(
			120_000,
		);
	});

	test("slow doubles the period and fast halves it", () => {
		const normal = loopPeriodTicks({ presetId: "pulse", speed: "normal" });
		expect(loopPeriodTicks({ presetId: "pulse", speed: "slow" })).toBe(
			normal * 2,
		);
		expect(loopPeriodTicks({ presetId: "pulse", speed: "fast" })).toBe(
			normal * 0.5,
		);
	});

	test("fast halves the already short shake period", () => {
		expect(loopPeriodTicks({ presetId: "shake", speed: "fast" })).toBe(12_000);
	});
});

describe("planLoop", () => {
	test("pulse breathes the scale up once per half period", () => {
		const plans = planFor({ presetId: "pulse" });

		expect(plans.map((plan) => plan.path)).toEqual([
			"transform.scaleX",
			"transform.scaleY",
		]);
		expect(timesOf({ plans, path: "transform.scaleX" })).toEqual([
			0,
			60_000,
			120_000,
			180_000,
			240_000,
			CLIP,
		]);
		expect(valuesOf({ plans, path: "transform.scaleX" })).toEqual([
			1, 1.08, 1, 1.08, 1, 1.08,
		]);
		expect(valuesOf({ plans, path: "transform.scaleY" })).toEqual([
			1, 1.08, 1, 1.08, 1, 1.08,
		]);
	});

	test("sway rocks the rotation either side of rest", () => {
		const plans = planFor({ presetId: "sway" });

		expect(plans.map((plan) => plan.path)).toEqual(["transform.rotate"]);
		expect(timesOf({ plans, path: "transform.rotate" })).toEqual([
			0,
			30_000,
			60_000,
			90_000,
			120_000,
			150_000,
			180_000,
			210_000,
			240_000,
			270_000,
			CLIP,
		]);
		expect(valuesOf({ plans, path: "transform.rotate" })).toEqual([
			0, 6, 0, -6, 0, 6, 0, -6, 0, 6, 0,
		]);
	});

	test("float drifts up before dropping below rest", () => {
		const plans = planFor({ presetId: "float" });

		expect(plans.map((plan) => plan.path)).toEqual(["transform.positionY"]);
		// Positive Y is down, so the peak is the resting value minus 14.
		expect(valuesOf({ plans, path: "transform.positionY" })).toEqual([
			0, -14, 0, 14, 0, -14, 0, 14, 0, -14, 0,
		]);
	});

	test("wobble shakes the rotation and scale on the same period", () => {
		const plans = planFor({ presetId: "wobble" });

		expect(plans.map((plan) => plan.path)).toEqual([
			"transform.scaleX",
			"transform.rotate",
		]);
		expect(valuesOf({ plans, path: "transform.scaleX" })).toEqual([
			1, 1.04, 1, 1.04, 1, 1.04,
		]);
		expect(valuesOf({ plans, path: "transform.rotate" })).toEqual([
			0, 4, 0, -4, 0, 4, 0, -4, 0, 4, 0,
		]);

		const scaleTimes = timesOf({ plans, path: "transform.scaleX" });
		const rotateTimes = timesOf({ plans, path: "transform.rotate" });
		expect(scaleTimes[scaleTimes.length - 1]).toBe(
			rotateTimes[rotateTimes.length - 1],
		);
	});

	test("shake jitters position and rotation fast", () => {
		const plans = planFor({ presetId: "shake", elementDuration: 120_000 });

		expect(LOOP_PERIOD_SECONDS.shake).toBe(0.2);
		expect(plans.map((plan) => plan.path)).toEqual([
			"transform.positionX",
			"transform.rotate",
		]);

		// A 0.2 s period is 24_000 ticks, so a two-sided wave keys every 6_000.
		const times = timesOf({ plans, path: "transform.positionX" });
		expect(times).toEqual(
			Array.from({ length: 21 }, (_, index) => index * 6_000),
		);
		expect(times[times.length - 1]).toBe(120_000);

		const xValues = valuesOf({ plans, path: "transform.positionX" });
		expect(xValues.slice(0, 4)).toEqual([0, 8, 0, -8]);
		expect(xValues[xValues.length - 1]).toBe(0);

		const rotateValues = valuesOf({ plans, path: "transform.rotate" });
		expect(Math.max(...rotateValues)).toBe(1.5);
		expect(Math.min(...rotateValues)).toBe(-1.5);
		expect(rotateValues.slice(0, 4)).toEqual([0, 1.5, 0, -1.5]);
	});

	test("an explicit periodTicks still wins for shake", () => {
		const plans = planFor({ presetId: "shake", periodTicks: 120_000 });

		// A 1 s period keys every quarter, so every 30_000 ticks.
		expect(timesOf({ plans, path: "transform.positionX" })).toEqual([
			0,
			30_000,
			60_000,
			90_000,
			120_000,
			150_000,
			180_000,
			210_000,
			240_000,
			270_000,
			CLIP,
		]);
		expect(
			valuesOf({ plans, path: "transform.positionX" }).slice(0, 4),
		).toEqual([0, 8, 0, -8]);
	});

	test("bounce hops the clip up twice a second", () => {
		const plans = planFor({
			presetId: "bounce",
			elementDuration: 144_000,
			resting: { ...RESTING, positionY: 10 },
		});

		expect(LOOP_PERIOD_SECONDS.bounce).toBe(0.6);
		expect(plans.map((plan) => plan.path)).toEqual(["transform.positionY"]);

		// A 0.6 s period is 72_000 ticks, so a one-sided wave keys every 36_000.
		expect(timesOf({ plans, path: "transform.positionY" })).toEqual([
			0, 36_000, 72_000, 108_000, 144_000,
		]);
		// Negative Y is up: the peak lifts the clip 24 above its resting 10.
		expect(valuesOf({ plans, path: "transform.positionY" })).toEqual([
			10, -14, 10, -14, 10,
		]);
	});

	test("breathe swells the scale slowly on both axes", () => {
		const plans = planFor({
			presetId: "breathe",
			elementDuration: 720_000,
			resting: { ...RESTING, scaleX: 2, scaleY: 2 },
		});

		expect(LOOP_PERIOD_SECONDS.breathe).toBe(3);
		expect(plans.map((plan) => plan.path)).toEqual([
			"transform.scaleX",
			"transform.scaleY",
		]);

		// A 3 s period is 360_000 ticks, so a one-sided wave keys every 180_000.
		expect(timesOf({ plans, path: "transform.scaleX" })).toEqual([
			0, 180_000, 360_000, 540_000, 720_000,
		]);
		expect(valuesOf({ plans, path: "transform.scaleX" })).toEqual([
			2, 2.06, 2, 2.06, 2,
		]);
		expect(valuesOf({ plans, path: "transform.scaleY" })).toEqual([
			2, 2.06, 2, 2.06, 2,
		]);
	});

	test("breathe caps its long period to a short clip", () => {
		const plans = planFor({ presetId: "breathe", elementDuration: 120_000 });

		expect(timesOf({ plans, path: "transform.scaleX" })).toEqual([
			0, 60_000, 120_000,
		]);
		expect(valuesOf({ plans, path: "transform.scaleX" })).toEqual([1, 1.03, 1]);
	});

	test("pulse keeps the one second default period", () => {
		const plans = planFor({ presetId: "pulse" });

		expect(timesOf({ plans, path: "transform.scaleX" })).toEqual([
			0,
			60_000,
			120_000,
			180_000,
			240_000,
			CLIP,
		]);
	});

	test("a clip shorter than one period clamps the period to the clip", () => {
		const plans = planFor({ presetId: "pulse", elementDuration: 48_000 });
		const times = timesOf({ plans, path: "transform.scaleX" });

		expect(times[0]).toBe(0);
		expect(times[times.length - 1]).toBe(48_000);
		expect(times).toEqual([0, 24_000, 48_000]);
		expect(valuesOf({ plans, path: "transform.scaleX" })).toEqual([1, 1.08, 1]);
	});

	test("a longer period is clamped down to the clip", () => {
		const plans = planFor({ presetId: "pulse", periodTicks: 600_000 });

		expect(timesOf({ plans, path: "transform.scaleX" })).toEqual([
			0,
			150_000,
			CLIP,
		]);
	});

	test("a clip ending mid-period closes cleanly on the wave value", () => {
		const plans = planFor({ presetId: "sway", elementDuration: 312_000 });
		const times = timesOf({ plans, path: "transform.rotate" });
		const values = valuesOf({ plans, path: "transform.rotate" });

		expect(times[times.length - 1]).toBe(312_000);
		// 2.6 periods is 40% of the way from rest down to the trough.
		expect(values[values.length - 1]).toBe(-2.4);
		expect(values.length).toBe(times.length);
	});

	test("resting values other than identity are respected", () => {
		const pulse = planFor({
			presetId: "pulse",
			resting: { ...RESTING, scaleX: 2 },
		});
		expect(valuesOf({ plans: pulse, path: "transform.scaleX" })).toEqual([
			2, 2.16, 2, 2.16, 2, 2.16,
		]);

		const sway = planFor({
			presetId: "sway",
			resting: { ...RESTING, rotate: 10 },
		});
		expect(valuesOf({ plans: sway, path: "transform.rotate" })).toEqual([
			10, 16, 10, 4, 10, 16, 10, 4, 10, 16, 10,
		]);
	});

	test("every key except the last uses the sine easing", () => {
		for (const preset of LOOP_PRESETS) {
			for (const plan of planFor({ presetId: preset.id })) {
				for (let index = 0; index < plan.keys.length; index++) {
					const key = plan.keys[index];
					if (!key) continue;
					const isLast = index === plan.keys.length - 1;
					expect(key.easing).toEqual(isLast ? "linear" : EASE_IN_OUT_SINE);
					expect(Number.isFinite(key.value)).toBe(true);
					expect(key.time).toBeGreaterThanOrEqual(0);
					expect(key.time).toBeLessThanOrEqual(CLIP);
					if (index > 0) {
						expect(key.time).toBeGreaterThan(plan.keys[index - 1]?.time ?? -1);
					}
				}
				expect(plan.keys[plan.keys.length - 1]?.time).toBe(CLIP);
			}
		}
	});

	test("rejects a clip with no duration", () => {
		expect(() => planFor({ presetId: "pulse", elementDuration: 0 })).toThrow(
			RangeError,
		);
		expect(() => planFor({ presetId: "pulse", elementDuration: -1 })).toThrow(
			RangeError,
		);
		expect(() =>
			planFor({ presetId: "pulse", elementDuration: Number.NaN }),
		).toThrow(RangeError);
		expect(() =>
			planFor({ presetId: "pulse", elementDuration: Number.POSITIVE_INFINITY }),
		).toThrow(RangeError);
	});

	test("rejects a non-positive period", () => {
		expect(() => planFor({ presetId: "sway", periodTicks: 0 })).toThrow(
			RangeError,
		);
		expect(() => planFor({ presetId: "sway", periodTicks: -5 })).toThrow(
			RangeError,
		);
		expect(() =>
			planFor({ presetId: "sway", periodTicks: Number.NaN }),
		).toThrow(RangeError);
	});

	test("a slow bounce halves the key spacing on a 2.4 s clip", () => {
		const plans = planFor({
			presetId: "bounce",
			elementDuration: 288_000,
			periodTicks: loopPeriodTicks({ presetId: "bounce", speed: "slow" }),
		});

		// 0.6 s doubled is 1.2 s (144_000 ticks); a one-sided wave keys every
		// 72_000 instead of the normal 36_000.
		expect(loopPeriodTicks({ presetId: "bounce", speed: "slow" })).toBe(
			144_000,
		);
		expect(timesOf({ plans, path: "transform.positionY" })).toEqual([
			0, 72_000, 144_000, 216_000, 288_000,
		]);
	});

	test("leaves the resting values untouched", () => {
		const resting: RestingValues = { ...RESTING };
		const snapshot = { ...resting };

		planFor({ presetId: "wobble", resting });
		planFor({ presetId: "float", resting });

		expect(resting).toEqual(snapshot);
	});
});
