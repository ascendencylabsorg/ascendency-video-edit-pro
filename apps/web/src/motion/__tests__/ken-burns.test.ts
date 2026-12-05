import { describe, expect, test } from "bun:test";
import type { MotionPath, MotionPlan, RestingValues } from "../plan";
import {
	KEN_BURNS_PAN,
	KEN_BURNS_PRESETS,
	KEN_BURNS_SCALE,
	KEN_BURNS_SCOPES,
	KEN_BURNS_STRENGTHS,
	type KenBurnsPresetId,
	type KenBurnsStrengthId,
	kenBurnsImageIds,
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
	strength,
}: {
	presetId: KenBurnsPresetId;
	elementDuration?: number;
	resting?: RestingValues;
	strength?: KenBurnsStrengthId;
}): MotionPlan[] =>
	planKenBurns({ presetId, elementDuration, resting, strength });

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

describe("KEN_BURNS_SCOPES", () => {
	test("offers the clip and track scopes in display order", () => {
		expect(KEN_BURNS_SCOPES.map((scope) => scope.id)).toEqual([
			"clip",
			"track",
		]);
	});
});

describe("kenBurnsImageIds", () => {
	test("lists image ids only, ordered by start time", () => {
		const elements = [
			{ id: "video", type: "video", startTime: 0 },
			{ id: "B", type: "image", startTime: 240_000 },
			{ id: "text", type: "text", startTime: 0 },
			{ id: "A", type: "image", startTime: 0 },
		];

		expect(kenBurnsImageIds({ elements })).toEqual(["A", "B"]);
	});

	test("an empty track yields no ids", () => {
		expect(kenBurnsImageIds({ elements: [] })).toEqual([]);
	});

	test("leaves the input list untouched", () => {
		const elements = [
			{ id: "B", type: "image", startTime: 240_000 },
			{ id: "video", type: "video", startTime: 0 },
			{ id: "A", type: "image", startTime: 0 },
		];
		const snapshot = structuredClone(elements);

		kenBurnsImageIds({ elements });

		expect(elements).toEqual(snapshot);
		expect(elements.map((element) => element.id)).toEqual(["B", "video", "A"]);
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

	test("subtle and strong change how far a zoom travels", () => {
		const subtle = planFor({ presetId: "zoom-in", strength: "subtle" });
		expect(valuesOf({ plans: subtle, path: "transform.scaleX" })).toEqual([
			1, 1.08,
		]);
		expect(valuesOf({ plans: subtle, path: "transform.scaleY" })).toEqual([
			1, 1.08,
		]);

		const strong = planFor({ presetId: "zoom-in", strength: "strong" });
		expect(valuesOf({ plans: strong, path: "transform.scaleX" })).toEqual([
			1, 1.3,
		]);
		expect(valuesOf({ plans: strong, path: "transform.scaleY" })).toEqual([
			1, 1.3,
		]);
	});

	test("subtle and strong change how far a pan travels", () => {
		const strong = planFor({ presetId: "pan-left", strength: "strong" });
		expect(planOf({ plans: strong, path: "transform.positionX" }).keys).toEqual(
			[
				{ time: 0, value: 120, easing: "linear" },
				{ time: CLIP, value: -120, easing: "linear" },
			],
		);
		expect(valuesOf({ plans: strong, path: "transform.scaleX" })).toEqual([
			1.3, 1.3,
		]);

		const subtle = planFor({ presetId: "pan-left", strength: "subtle" });
		expect(valuesOf({ plans: subtle, path: "transform.positionX" })).toEqual([
			30, -30,
		]);
		expect(valuesOf({ plans: subtle, path: "transform.scaleX" })).toEqual([
			1.08, 1.08,
		]);
	});

	test("normal and an omitted strength plan every preset identically", () => {
		for (const preset of KEN_BURNS_PRESETS) {
			expect(planFor({ presetId: preset.id, strength: "normal" })).toEqual(
				planFor({ presetId: preset.id }),
			);
		}
	});

	test("lists the strengths in the order the picker shows them", () => {
		expect(KEN_BURNS_STRENGTHS.map((option) => option.id)).toEqual([
			"subtle",
			"normal",
			"strong",
		]);
		expect(KEN_BURNS_STRENGTHS.map((option) => option.label)).toEqual([
			"Subtle",
			"Normal",
			"Strong",
		]);
		expect(
			KEN_BURNS_STRENGTHS.find((option) => option.id === "normal"),
		).toEqual({ id: "normal", label: "Normal", scale: 1.15, pan: 60 });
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
