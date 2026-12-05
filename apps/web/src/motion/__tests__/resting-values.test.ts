import { expect, test } from "bun:test";
import { planMotion } from "@/motion";
import { restingValuesOf } from "@/motion/resting-values";

const DEFAULTS = {
	positionX: 0,
	positionY: 0,
	scaleX: 1,
	scaleY: 1,
	rotate: 0,
	opacity: 1,
};

test("reads every resting value from the flat param keys", () => {
	const resting = restingValuesOf({
		params: {
			"transform.positionX": 120,
			"transform.positionY": -40,
			"transform.scaleX": 2,
			"transform.scaleY": 0.5,
			"transform.rotate": 45,
			opacity: 0.8,
		},
	});

	expect(resting).toEqual({
		positionX: 120,
		positionY: -40,
		scaleX: 2,
		scaleY: 0.5,
		rotate: 45,
		opacity: 0.8,
	});
});

test("falls back to the neutral pose for empty and undefined params", () => {
	expect(restingValuesOf({ params: {} })).toEqual(DEFAULTS);
	expect(restingValuesOf({ params: undefined })).toEqual(DEFAULTS);
});

test("falls back to the neutral pose for non-finite and non-numeric values", () => {
	const resting = restingValuesOf({
		params: {
			"transform.positionX": Number.NaN,
			"transform.positionY": "not a number",
			"transform.scaleX": Number.POSITIVE_INFINITY,
			"transform.scaleY": null,
			"transform.rotate": "12",
			opacity: undefined,
		},
	});

	expect(resting).toEqual(DEFAULTS);
});

test("does not mutate the params it reads", () => {
	const params = {
		"transform.positionX": 120,
		"transform.positionY": -40,
		"transform.scaleX": 2,
		"transform.scaleY": 0.5,
		"transform.rotate": 45,
		opacity: 0.8,
	};
	const snapshot = structuredClone(params);

	restingValuesOf({ params });

	expect(params).toEqual(snapshot);
});

test("a slide up in plan starts one canvas height above the resting Y", () => {
	const plans = planMotion({
		presetId: "slide-up",
		phase: "in",
		elementDuration: 480_000,
		resting: restingValuesOf({ params: { "transform.positionY": -20 } }),
		canvas: { width: 1920, height: 1080 },
	});

	const positionY = plans.find(
		(plan) => plan.path === "transform.positionY",
	);
	expect(positionY?.keys[0]?.value).toBe(1060);
});
