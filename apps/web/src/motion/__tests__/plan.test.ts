import { describe, expect, test } from "bun:test";
import type { MotionPath, MotionPlan, RestingValues } from "../plan";
import { MOTION_SCOPES, planMotion } from "../plan";
import {
	DEFAULT_MOTION_SECONDS,
	EASE_IN,
	EASE_OUT,
	MOTION_PRESETS,
	type MotionPhase,
	type MotionPresetId,
} from "../presets";

const CLIP = 480_000; // 4 s

const RESTING: RestingValues = {
	positionX: 10,
	positionY: -20,
	scaleX: 1,
	scaleY: 1,
	rotate: 0,
	opacity: 1,
};

const CANVAS = { width: 1920, height: 1080 };

const planFor = ({
	presetId,
	phase,
	elementDuration = CLIP,
	motionTicks,
	resting = RESTING,
	canvas = CANVAS,
}: {
	presetId: MotionPresetId;
	phase: MotionPhase;
	elementDuration?: number;
	motionTicks?: number;
	resting?: RestingValues;
	canvas?: { width: number; height: number };
}): MotionPlan[] =>
	planMotion({
		presetId,
		phase,
		elementDuration,
		motionTicks,
		resting,
		canvas,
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

const timesOf = ({ plans, path }: { plans: MotionPlan[]; path: MotionPath }) =>
	planOf({ plans, path }).keys.map((key) => key.time);

const valuesOf = ({ plans, path }: { plans: MotionPlan[]; path: MotionPath }) =>
	planOf({ plans, path }).keys.map((key) => key.value);

describe("MOTION_PRESETS", () => {
	test("lists the presets in the order the pickers show them", () => {
		expect(MOTION_PRESETS.map((preset) => preset.id)).toEqual([
			"fade",
			"slide-left",
			"slide-right",
			"slide-up",
			"slide-down",
			"zoom",
			"pop",
			"spin",
			"zoom-out",
			"rotate",
			"swing",
			"fade-left",
			"fade-right",
			"fade-up",
			"fade-down",
			"squeeze",
			"drop-in",
			"rise-up",
			"spin-in",
			"diagonal-in-tl",
			"diagonal-in-br",
			"zoom-bounce",
			"tilt-in",
			"fade-zoom",
			"squeeze-tall",
			"roll-left",
			"roll-right",
			"grow",
			"shrink",
			"tilt-in-right",
			"diagonal-in-tr",
			"diagonal-in-bl",
			"half-spin",
			"stretch",
			"corner-zoom",
			"slide-zoom",
		]);
		expect(MOTION_PRESETS.map((preset) => preset.label)).toEqual([
			"Fade",
			"Slide left",
			"Slide right",
			"Slide up",
			"Slide down",
			"Zoom",
			"Pop",
			"Spin",
			"Zoom out",
			"Rotate",
			"Swing",
			"Fade left",
			"Fade right",
			"Fade up",
			"Fade down",
			"Squeeze",
			"Drop in",
			"Rise up",
			"Spin in",
			"Diagonal in (top left)",
			"Diagonal in (bottom right)",
			"Zoom bounce",
			"Tilt in",
			"Fade zoom",
			"Squeeze tall",
			"Roll left",
			"Roll right",
			"Grow",
			"Shrink",
			"Tilt in (right)",
			"Diagonal in (top right)",
			"Diagonal in (bottom left)",
			"Half spin",
			"Stretch",
			"Zoom from corner",
			"Slide zoom",
		]);
	});

	test("offers 36 presets, each with its own id", () => {
		expect(MOTION_PRESETS).toHaveLength(36);
		expect(new Set(MOTION_PRESETS.map((preset) => preset.id)).size).toBe(36);
	});

	test("has the default duration and easing curves", () => {
		expect(DEFAULT_MOTION_SECONDS).toBe(0.5);
		expect(EASE_OUT).toEqual([0, 0, 0.2, 1]);
		expect(EASE_IN).toEqual([0.8, 0, 1, 1]);
	});
});

describe("planMotion", () => {
	test("fade in runs opacity from 0 to the resting value", () => {
		expect(planFor({ presetId: "fade", phase: "in" })).toEqual([
			{
				path: "opacity",
				keys: [
					{ time: 0, value: 0, easing: EASE_OUT },
					{ time: 60_000, value: 1, easing: "linear" },
				],
			},
		]);
	});

	test("fade out runs opacity from the resting value to 0 at the very end", () => {
		expect(planFor({ presetId: "fade", phase: "out" })).toEqual([
			{
				path: "opacity",
				keys: [
					{ time: 420_000, value: 1, easing: EASE_IN },
					{ time: 480_000, value: 0, easing: "linear" },
				],
			},
		]);
	});

	test("slide left in comes in from the right edge and does not fade", () => {
		const plans = planFor({ presetId: "slide-left", phase: "in" });

		expect(plans.map((plan) => plan.path)).toEqual(["transform.positionX"]);
		expect(valuesOf({ plans, path: "transform.positionX" })).toEqual([
			1930, 10,
		]);
		expect(plans.some((plan) => plan.path === "opacity")).toBe(false);
	});

	test("slide right out leaves towards the right edge", () => {
		const plans = planFor({ presetId: "slide-right", phase: "out" });

		expect(timesOf({ plans, path: "transform.positionX" })).toEqual([
			420_000, 480_000,
		]);
		expect(valuesOf({ plans, path: "transform.positionX" })).toEqual([
			10, 1930,
		]);
	});

	test("slide up out leaves towards the top of the canvas", () => {
		const plans = planFor({ presetId: "slide-up", phase: "out" });

		expect(valuesOf({ plans, path: "transform.positionY" })).toEqual([
			-20, -1100,
		]);
	});

	test("slide left out leaves towards the left edge", () => {
		const plans = planFor({ presetId: "slide-left", phase: "out" });

		expect(valuesOf({ plans, path: "transform.positionX" })).toEqual([
			10, -1910,
		]);
	});

	test("zoom in scales up from half and fades in, in path order", () => {
		const plans = planFor({ presetId: "zoom", phase: "in" });

		expect(plans.map((plan) => plan.path)).toEqual([
			"transform.scaleX",
			"transform.scaleY",
			"opacity",
		]);
		expect(valuesOf({ plans, path: "transform.scaleX" })).toEqual([0.5, 1]);
		expect(valuesOf({ plans, path: "transform.scaleY" })).toEqual([0.5, 1]);
		expect(valuesOf({ plans, path: "opacity" })).toEqual([0, 1]);
	});

	test("spin in rotates half a turn into place", () => {
		const plans = planFor({ presetId: "spin", phase: "in" });

		expect(plans.map((plan) => plan.path)).toEqual([
			"transform.scaleX",
			"transform.scaleY",
			"transform.rotate",
			"opacity",
		]);
		expect(valuesOf({ plans, path: "transform.rotate" })).toEqual([-180, 0]);
	});

	test("pop in overshoots the resting scale before settling", () => {
		const plans = planFor({ presetId: "pop", phase: "in" });

		expect(timesOf({ plans, path: "transform.scaleX" })).toEqual([
			0, 42_000, 60_000,
		]);
		expect(valuesOf({ plans, path: "transform.scaleX" })).toEqual([
			0.3, 1.1, 1,
		]);
		expect(valuesOf({ plans, path: "transform.scaleY" })).toEqual([
			0.3, 1.1, 1,
		]);
		expect(valuesOf({ plans, path: "opacity" })).toEqual([0, 1]);
	});

	test("pop out overshoots on the way out and shrinks away", () => {
		const plans = planFor({ presetId: "pop", phase: "out" });

		expect(timesOf({ plans, path: "transform.scaleX" })).toEqual([
			420_000, 438_000, 480_000,
		]);
		expect(valuesOf({ plans, path: "transform.scaleX" })).toEqual([
			1, 1.1, 0.3,
		]);
		expect(valuesOf({ plans, path: "opacity" })).toEqual([1, 0]);
	});

	test("an animation longer than the clip is clamped to the clip", () => {
		const plans = planFor({
			presetId: "fade",
			phase: "in",
			motionTicks: 600_000,
		});

		expect(timesOf({ plans, path: "opacity" })).toEqual([0, 480_000]);
	});

	test("a bigger resting scale still zooms from half of it", () => {
		const plans = planFor({
			presetId: "zoom",
			phase: "in",
			resting: { ...RESTING, scaleX: 2 },
		});

		expect(valuesOf({ plans, path: "transform.scaleX" })).toEqual([1, 2]);
		expect(valuesOf({ plans, path: "transform.scaleY" })).toEqual([0.5, 1]);
	});

	test("every preset and phase keeps key times integral, ordered and inside the clip", () => {
		for (const preset of MOTION_PRESETS) {
			for (const phase of ["in", "out"] as const) {
				const plans = planFor({ presetId: preset.id, phase });

				expect(plans.length).toBeGreaterThan(0);
				for (const plan of plans) {
					expect(Number.isInteger(plan.keys[0].time)).toBe(true);
					for (let i = 0; i < plan.keys.length; i++) {
						const key = plan.keys[i];
						expect(Number.isInteger(key.time)).toBe(true);
						expect(key.time).toBeGreaterThanOrEqual(0);
						expect(key.time).toBeLessThanOrEqual(CLIP);
						expect(Number.isFinite(key.value)).toBe(true);
						if (i > 0) {
							expect(key.time).toBeGreaterThan(plan.keys[i - 1].time);
						}
					}
					expect(plan.keys[plan.keys.length - 1].easing).toBe("linear");
				}

				const anchorPath = plans[0].path;
				const anchorTimes = timesOf({ plans, path: anchorPath });
				expect(anchorTimes[0]).toBe(phase === "in" ? 0 : 420_000);
				expect(anchorTimes[anchorTimes.length - 1]).toBe(
					phase === "in" ? 60_000 : CLIP,
				);
			}
		}
	});

	test("a clip shorter than the animation still plans increasing keys", () => {
		for (const preset of MOTION_PRESETS) {
			for (const phase of ["in", "out"] as const) {
				const plans = planFor({
					presetId: preset.id,
					phase,
					elementDuration: 1,
				});

				for (const plan of plans) {
					for (let i = 1; i < plan.keys.length; i++) {
						expect(plan.keys[i].time).toBeGreaterThan(plan.keys[i - 1].time);
					}
					expect(plan.keys[plan.keys.length - 1].time).toBeLessThanOrEqual(1);
				}
			}
		}
	});

	test("rejects a clip with no duration", () => {
		expect(() =>
			planFor({ presetId: "fade", phase: "in", elementDuration: 0 }),
		).toThrow(RangeError);
		expect(() =>
			planFor({ presetId: "fade", phase: "in", elementDuration: -1 }),
		).toThrow(RangeError);
		expect(() =>
			planFor({ presetId: "fade", phase: "in", elementDuration: Number.NaN }),
		).toThrow(RangeError);
	});

	test("rejects a non-positive animation length", () => {
		expect(() =>
			planFor({ presetId: "fade", phase: "in", motionTicks: 0 }),
		).toThrow(RangeError);
		expect(() =>
			planFor({ presetId: "fade", phase: "in", motionTicks: -5 }),
		).toThrow(RangeError);
	});

	test("rejects an empty canvas", () => {
		expect(() =>
			planFor({
				presetId: "slide-left",
				phase: "in",
				canvas: { width: 0, height: 1080 },
			}),
		).toThrow(RangeError);
		expect(() =>
			planFor({
				presetId: "slide-up",
				phase: "out",
				canvas: { width: 1920, height: -1 },
			}),
		).toThrow(RangeError);
	});

	test("leaves the resting values untouched", () => {
		const resting: RestingValues = { ...RESTING };
		const snapshot = { ...resting };

		planFor({ presetId: "spin", phase: "out", resting });
		planFor({ presetId: "pop", phase: "in", resting });

		expect(resting).toEqual(snapshot);
	});
});

describe("motion scopes", () => {
	test("lists the clip scope before the track scope", () => {
		expect(MOTION_SCOPES.map((scope) => scope.id)).toEqual(["clip", "track"]);
		expect(MOTION_SCOPES.map((scope) => scope.label)).toEqual([
			"This clip",
			"Every clip on this track",
		]);
	});
});
