import { describe, expect, test } from "bun:test";
import type { MotionPath, MotionPlan, RestingValues } from "../plan";
import {
	KEN_BURNS_PAN,
	KEN_BURNS_PRESETS,
	KEN_BURNS_SCALE,
	type KenBurnsPresetId,
	planKenBurns,
} from "../ken-burns";

const CLIP = 600_000; // 5 s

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
}: {
	presetId: KenBurnsPresetId;
	elementDuration?: number;
	resting?: RestingValues;
}): MotionPlan[] => planKenBurns({ presetId, elementDuration, resting });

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

describe("ken burns presets", () => {
	test("lists the presets in the order the picker shows them", () => {
		expect(KEN_BURNS_PRESETS.map((preset) => preset.id)).toEqual([
			"zoom-in",
			"zoom-out",
			"pan-left",
			"pan-right",
			"pan-up",
			"pan-down",
		]);
		expect(KEN_BURNS_PRESETS.map((preset) => preset.label)).toEqual([
			"Zoom in",
			"Zoom out",
			"Pan left",
			"Pan right",
			"Pan up",
			"Pan down",
		]);
	});

	test("has the documented scale and pan distances", () => {
		expect(KEN_BURNS_SCALE).toBe(1.15);
		expect(KEN_BURNS_PAN).toBe(60);
	});
});

describe("planKenBurns", () => {
	test("zoom in grows the scale from rest over the whole clip", () => {
		const plans = planFor({ presetId: "zoom-in" });

		expect(plans.map((plan) => plan.path)).toEqual([
			"transform.scaleX",
			"transform.scaleY",
		]);
		for (const path of ["transform.scaleX", "transform.scaleY"] as const) {
			expect(planOf({ plans, path }).keys).toEqual([
				{ time: 0, value: 1, easing: "linear" },
				{ time: CLIP, value: 1.15, easing: "linear" },
			]);
		}
	});

	test("zoom out shrinks the scale back to rest over the whole clip", () => {
		const plans = planFor({ presetId: "zoom-out" });

		expect(plans.map((plan) => plan.path)).toEqual([
			"transform.scaleX",
			"transform.scaleY",
		]);
		expect(valuesOf({ plans, path: "transform.scaleX" })).toEqual([1.15, 1]);
		expect(valuesOf({ plans, path: "transform.scaleY" })).toEqual([1.15, 1]);
	});

	test("pan left drifts left with the scale held above rest", () => {
		const plans = planFor({ presetId: "pan-left" });

		expect(plans.map((plan) => plan.path)).toEqual([
			"transform.positionX",
			"transform.scaleX",
			"transform.scaleY",
		]);
		expect(planOf({ plans, path: "transform.positionX" }).keys).toEqual([
			{ time: 0, value: 60, easing: "linear" },
			{ time: CLIP, value: -60, easing: "linear" },
		]);
		expect(valuesOf({ plans, path: "transform.scaleX" })).toEqual([1.15, 1.15]);
		expect(valuesOf({ plans, path: "transform.scaleY" })).toEqual([1.15, 1.15]);
	});

	test("pan right drifts right with the scale held above rest", () => {
		const plans = planFor({ presetId: "pan-right" });

		expect(plans.map((plan) => plan.path)).toEqual([
			"transform.positionX",
			"transform.scaleX",
			"transform.scaleY",
		]);
		expect(valuesOf({ plans, path: "transform.positionX" })).toEqual([-60, 60]);
	});

	test("pan up draws the picture upwards with the scale held above rest", () => {
		const plans = planFor({ presetId: "pan-up" });

		expect(plans.map((plan) => plan.path)).toEqual([
			"transform.positionY",
			"transform.scaleX",
			"transform.scaleY",
		]);
		expect(planOf({ plans, path: "transform.positionY" }).keys).toEqual([
			{ time: 0, value: 60, easing: "linear" },
			{ time: CLIP, value: -60, easing: "linear" },
		]);
		expect(valuesOf({ plans, path: "transform.scaleX" })).toEqual([1.15, 1.15]);
		expect(valuesOf({ plans, path: "transform.scaleY" })).toEqual([1.15, 1.15]);
	});

	test("pan down draws the picture downwards with the scale held above rest", () => {
		const plans = planFor({ presetId: "pan-down" });

		expect(plans.map((plan) => plan.path)).toEqual([
			"transform.positionY",
			"transform.scaleX",
			"transform.scaleY",
		]);
		expect(valuesOf({ plans, path: "transform.positionY" })).toEqual([-60, 60]);
		expect(valuesOf({ plans, path: "transform.scaleX" })).toEqual([1.15, 1.15]);
		expect(valuesOf({ plans, path: "transform.scaleY" })).toEqual([1.15, 1.15]);
	});

	test("vertical pans respect a resting positionY", () => {
		const plans = planFor({
			presetId: "pan-up",
			resting: { ...RESTING, positionY: 100 },
		});
		expect(valuesOf({ plans, path: "transform.positionY" })).toEqual([160, 40]);
	});

	test("every plan has exactly a start and an end key, both linear", () => {
		for (const preset of KEN_BURNS_PRESETS) {
			for (const plan of planFor({ presetId: preset.id })) {
				expect(plan.keys.length).toBe(2);
				expect(plan.keys[0]?.time).toBe(0);
				expect(plan.keys[1]?.time).toBe(CLIP);
				expect(plan.keys[0]?.easing).toBe("linear");
				expect(plan.keys[1]?.easing).toBe("linear");
			}
		}
	});

	test("resting values other than identity are respected", () => {
		const zoom = planFor({
			presetId: "zoom-in",
			resting: { ...RESTING, scaleX: 2 },
		});
		const endValue = valuesOf({ plans: zoom, path: "transform.scaleX" })[1];
		expect(endValue).toBeDefined();
		expect(Math.abs((endValue ?? 0) - 2.3)).toBeLessThan(1e-9);
		// scaleY is untouched by resting.scaleX, so it still starts at 1.
		expect(valuesOf({ plans: zoom, path: "transform.scaleY" })).toEqual([
			1, 1.15,
		]);

		const pan = planFor({
			presetId: "pan-left",
			resting: { ...RESTING, positionX: 100 },
		});
		expect(valuesOf({ plans: pan, path: "transform.positionX" })).toEqual([
			160, 40,
		]);
	});

	test("rejects a clip with no duration", () => {
		expect(() => planFor({ presetId: "zoom-in", elementDuration: 0 })).toThrow(
			RangeError,
		);
		expect(() => planFor({ presetId: "zoom-in", elementDuration: -1 })).toThrow(
			RangeError,
		);
		expect(() =>
			planFor({ presetId: "zoom-in", elementDuration: Number.NaN }),
		).toThrow(RangeError);
	});
});
