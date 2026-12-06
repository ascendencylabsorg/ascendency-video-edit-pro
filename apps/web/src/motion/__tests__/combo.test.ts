import { describe, expect, test } from "bun:test";
import type { MotionPath, MotionPlan, RestingValues } from "../plan";
import {
	COMBO_MIN_SECONDS,
	COMBO_PRESETS,
	COMBO_SCOPES,
	type ComboPresetId,
	planCombo,
} from "../combo";

const CLIP = 240_000; // 2 s

const CANVAS = { width: 1920, height: 1080 };

const RESTING: RestingValues = {
	positionX: 0,
	positionY: 0,
	scaleX: 1,
	scaleY: 1,
	rotate: 0,
	opacity: 1,
};

const planFor = ({
	preset,
	durationTicks = CLIP,
	resting = RESTING,
	canvasSize = CANVAS,
}: {
	preset: ComboPresetId;
	durationTicks?: number;
	resting?: RestingValues;
	canvasSize?: { width: number; height: number };
}): MotionPlan[] => planCombo({ preset, durationTicks, resting, canvasSize });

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

describe("combo presets", () => {
	test("lists sixteen unique presets in the order the picker shows them", () => {
		expect(COMBO_PRESETS.map((preset) => preset.id)).toEqual([
			"zoom-in-out",
			"drop-settle",
			"spin-in-out",
			"rock",
			"rise-fall",
			"pulse-once",
			"tilt-in-out",
			"slide-through",
			"fade-in-out",
			"zoom-through",
			"slide-up-through",
			"pop-in-out",
			"squeeze-in-out",
			"drift",
			"heartbeat",
			"diagonal-through",
		]);
		expect(COMBO_PRESETS.map((preset) => preset.label)).toEqual([
			"Zoom in-out",
			"Drop and settle",
			"Spin in-out",
			"Rock",
			"Rise and fall",
			"Pulse once",
			"Tilt in-out",
			"Slide through",
			"Fade in-out",
			"Zoom through",
			"Slide up through",
			"Pop in-out",
			"Squeeze in-out",
			"Drift",
			"Heartbeat",
			"Diagonal through",
		]);
		expect(new Set(COMBO_PRESETS.map((preset) => preset.id)).size).toBe(16);
	});

	test("offers the clip and track scopes in display order", () => {
		expect(COMBO_SCOPES.map((scope) => scope.id)).toEqual(["clip", "track"]);
	});

	test("needs a clip of at least three tenths of a second", () => {
		expect(COMBO_MIN_SECONDS).toBe(0.3);
	});
});

describe("planCombo", () => {
	test("every preset spans the whole clip", () => {
		for (const preset of COMBO_PRESETS) {
			const plans = planFor({ preset: preset.id });
			expect(plans.length).toBeGreaterThan(0);

			for (const plan of plans) {
				expect(plan.keys[0]?.time).toBe(0);
				expect(plan.keys[plan.keys.length - 1]?.time).toBe(CLIP);
			}
		}
	});

	test("zoom in-out pulls back to 60% of rest at both ends", () => {
		const plans = planFor({ preset: "zoom-in-out" });

		for (const path of ["transform.scaleX", "transform.scaleY"] as const) {
			expect(timesOf({ plans, path })).toEqual([0, 60_000, 180_000, CLIP]);
			expect(valuesOf({ plans, path })).toEqual([0.6, 1, 1, 0.6]);
		}
		expect(timesOf({ plans, path: "opacity" })).toEqual([
			0,
			60_000,
			180_000,
			CLIP,
		]);
		expect(valuesOf({ plans, path: "opacity" })).toEqual([0, 1, 1, 0]);
	});

	test("zoom in-out respects a resting scale of 2", () => {
		const plans = planFor({
			preset: "zoom-in-out",
			resting: { ...RESTING, scaleX: 2, scaleY: 2 },
		});

		expect(valuesOf({ plans, path: "transform.scaleX" })[0]).toBe(1.2);
		expect(valuesOf({ plans, path: "transform.scaleY" })[3]).toBe(1.2);
		expect(valuesOf({ plans, path: "transform.scaleX" })).toEqual([
			1.2, 2, 2, 1.2,
		]);
	});

	test("drop and settle falls in from above and lands on rest", () => {
		const plans = planFor({ preset: "drop-settle" });
		const keys = planOf({ plans, path: "transform.positionY" }).keys;

		expect(keys.map((key) => key.time)).toEqual([0, 72_000, 108_000, CLIP]);
		expect(keys[0]?.value).toBe(-270); // -0.25 * 1080
		expect(keys[1]?.value).toBe(21.6); // +0.02 * 1080 overshoot
		expect(keys[2]?.value).toBe(0);
		expect(keys[3]?.value).toBe(0);
		expect(valuesOf({ plans, path: "opacity" })).toEqual([0, 1, 1]);
	});

	test("spin in-out turns and scales back out again", () => {
		const plans = planFor({ preset: "spin-in-out" });

		expect(timesOf({ plans, path: "transform.rotate" })).toEqual([
			0,
			72_000,
			168_000,
			CLIP,
		]);
		expect(valuesOf({ plans, path: "transform.rotate" })).toEqual([
			-180, 0, 0, 180,
		]);
		expect(valuesOf({ plans, path: "transform.scaleX" })).toEqual([
			0.5, 1, 1, 0.5,
		]);
		expect(valuesOf({ plans, path: "transform.scaleY" })).toEqual([
			0.5, 1, 1, 0.5,
		]);
	});

	test("rock swings the six listed angles", () => {
		const plans = planFor({ preset: "rock" });

		expect(timesOf({ plans, path: "transform.rotate" })).toEqual([
			0,
			48_000,
			96_000,
			144_000,
			192_000,
			CLIP,
		]);
		expect(valuesOf({ plans, path: "transform.rotate" })).toEqual([
			0, -6, 6, -6, 6, 0,
		]);
	});

	test("rise and fall lifts from below and fades at both ends", () => {
		const plans = planFor({ preset: "rise-fall" });

		expect(valuesOf({ plans, path: "transform.positionY" })).toEqual([
			162, 0, 0, 162,
		]);
		expect(valuesOf({ plans, path: "opacity" })).toEqual([0, 1, 1, 0]);
	});

	test("pulse once peaks at 1.15x rest halfway through", () => {
		const plans = planFor({ preset: "pulse-once" });

		expect(timesOf({ plans, path: "transform.scaleX" })).toEqual([
			0,
			120_000,
			CLIP,
		]);
		expect(valuesOf({ plans, path: "transform.scaleX" })).toEqual([1, 1.15, 1]);
		expect(valuesOf({ plans, path: "transform.scaleY" })).toEqual([1, 1.15, 1]);
	});

	test("tilt in-out leans out and comes back", () => {
		const plans = planFor({ preset: "tilt-in-out" });

		expect(valuesOf({ plans, path: "transform.rotate" })).toEqual([
			-15, 0, 0, 15,
		]);
		expect(valuesOf({ plans, path: "opacity" })).toEqual([0, 1, 1, 0]);
	});

	test("slide through enters from the left and leaves to the right", () => {
		const plans = planFor({ preset: "slide-through" });

		expect(timesOf({ plans, path: "transform.positionX" })).toEqual([
			0,
			72_000,
			168_000,
			CLIP,
		]);
		expect(valuesOf({ plans, path: "transform.positionX" })).toEqual([
			-1152, 0, 0, 1152,
		]);
	});

	test("a clip shorter than 0.3 s gets an empty plan", () => {
		for (const preset of COMBO_PRESETS) {
			expect(planFor({ preset: preset.id, durationTicks: 24_000 })).toEqual([]);
			expect(planFor({ preset: preset.id, durationTicks: 35_999 })).toEqual([]);
		}
	});

	test("every key is an integer tick and times strictly increase", () => {
		for (const preset of COMBO_PRESETS) {
			for (const plan of planFor({ preset: preset.id })) {
				let previous = -1;
				for (const key of plan.keys) {
					expect(Number.isInteger(key.time)).toBe(true);
					expect(key.time).toBeGreaterThan(previous);
					previous = key.time;
				}
			}
		}
	});
});
