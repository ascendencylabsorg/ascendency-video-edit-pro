import { describe, expect, test } from "bun:test";
import type { MotionPath, MotionPlan, RestingValues } from "../plan";
import { planMotion } from "../plan";
import {
	EASE_IN,
	EASE_OUT,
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

/** The presets this order adds, in display order. */
const NEW_PRESETS = [
	"drop-in",
	"rise-up",
	"spin-in",
	"diagonal-in-tl",
	"diagonal-in-br",
	"zoom-bounce",
	"tilt-in",
	"fade-zoom",
] as const;

type NewPresetId = (typeof NEW_PRESETS)[number];

const PATH_ORDER: readonly MotionPath[] = [
	"transform.positionX",
	"transform.positionY",
	"transform.scaleX",
	"transform.scaleY",
	"transform.rotate",
	"opacity",
];

const RESTING_FOR_PATH: Record<MotionPath, number> = {
	"transform.positionX": RESTING.positionX,
	"transform.positionY": RESTING.positionY,
	"transform.scaleX": RESTING.scaleX,
	"transform.scaleY": RESTING.scaleY,
	"transform.rotate": RESTING.rotate,
	opacity: RESTING.opacity,
};

/** Where each preset starts when it moves in. */
const IN_OFF_POSE: Record<NewPresetId, Partial<Record<MotionPath, number>>> = {
	"drop-in": { "transform.positionY": -290 },
	"rise-up": { "transform.positionY": 250 },
	"spin-in": {
		"transform.scaleX": 0.3,
		"transform.scaleY": 0.3,
		"transform.rotate": -360,
	},
	"diagonal-in-tl": {
		"transform.positionX": -566,
		"transform.positionY": -344,
		opacity: 0,
	},
	"diagonal-in-br": {
		"transform.positionX": 586,
		"transform.positionY": 304,
		opacity: 0,
	},
	"zoom-bounce": { "transform.scaleX": 0.5, "transform.scaleY": 0.5 },
	"tilt-in": { "transform.rotate": -15, opacity: 0 },
	"fade-zoom": {
		"transform.scaleX": 1.2,
		"transform.scaleY": 1.2,
		opacity: 0,
	},
};

/** Where each preset ends when it moves out (the diagonal presets mirror). */
const OUT_OFF_POSE: Record<NewPresetId, Partial<Record<MotionPath, number>>> = {
	...IN_OFF_POSE,
	"diagonal-in-tl": {
		"transform.positionX": 586,
		"transform.positionY": 304,
		opacity: 0,
	},
	"diagonal-in-br": {
		"transform.positionX": -566,
		"transform.positionY": -344,
		opacity: 0,
	},
};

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

const pathsOf = ({ plans }: { plans: MotionPlan[] }): MotionPath[] =>
	plans.map((plan) => plan.path);

const valuesOf = ({ plans, path }: { plans: MotionPlan[]; path: MotionPath }) =>
	planOf({ plans, path }).keys.map((key) => key.value);

const timesOf = ({ plans, path }: { plans: MotionPlan[]; path: MotionPath }) =>
	planOf({ plans, path }).keys.map((key) => key.time);

const movedPathsOf = ({
	offPose,
}: {
	offPose: Partial<Record<MotionPath, number>>;
}): MotionPath[] => PATH_ORDER.filter((path) => offPose[path] !== undefined);

const offValueOf = ({
	offPose,
	path,
}: {
	offPose: Partial<Record<MotionPath, number>>;
	path: MotionPath;
}): number => {
	const value = offPose[path];
	if (value === undefined) throw new Error(`no off-pose for ${path}`);
	return value;
};

describe("more in and out presets", () => {
	test("each new preset runs from its off-pose to rest going in, and back going out", () => {
		for (const presetId of NEW_PRESETS) {
			for (const phase of ["in", "out"] as const) {
				const offPose =
					phase === "in" ? IN_OFF_POSE[presetId] : OUT_OFF_POSE[presetId];
				const movedPaths = movedPathsOf({ offPose });
				const plans = planFor({ presetId, phase });

				expect(pathsOf({ plans })).toEqual(movedPaths);

				for (const path of movedPaths) {
					const values = valuesOf({ plans, path });
					const offValue = offValueOf({ offPose, path });
					const restingValue = RESTING_FOR_PATH[path];
					const first = values[0];
					const last = values[values.length - 1];

					if (phase === "in") {
						expect(first).toBeCloseTo(offValue, 6);
						expect(last).toBeCloseTo(restingValue, 6);
					} else {
						expect(first).toBeCloseTo(restingValue, 6);
						expect(last).toBeCloseTo(offValue, 6);
					}
				}
			}
		}
	});

	test("every new preset eases out of its off-pose going in and into rest going out", () => {
		for (const presetId of NEW_PRESETS) {
			const inPlans = planFor({ presetId, phase: "in" });
			const outPlans = planFor({ presetId, phase: "out" });

			expect(inPlans[0].keys[0].easing).toEqual(EASE_OUT);
			expect(outPlans[0].keys[0].easing).toEqual(EASE_IN);
		}
	});

	test("drop in starts a quarter of the canvas above rest and bounces 4% past it", () => {
		const inPlans = planFor({ presetId: "drop-in", phase: "in" });

		expect(timesOf({ plans: inPlans, path: "transform.positionY" })).toEqual([
			0, 42_000, 60_000,
		]);
		expect(valuesOf({ plans: inPlans, path: "transform.positionY" })).toEqual([
			-290, 23.2, -20,
		]);

		const outPlans = planFor({ presetId: "drop-in", phase: "out" });

		expect(timesOf({ plans: outPlans, path: "transform.positionY" })).toEqual([
			420_000, 438_000, 480_000,
		]);
		expect(valuesOf({ plans: outPlans, path: "transform.positionY" })).toEqual([
			-20, 23.2, -290,
		]);
	});

	test("rise up comes from a quarter of the canvas below rest", () => {
		const plans = planFor({ presetId: "rise-up", phase: "in" });

		expect(pathsOf({ plans })).toEqual(["transform.positionY"]);
		expect(valuesOf({ plans, path: "transform.positionY" })).toEqual([
			250, -20,
		]);
	});

	test("spin in turns a full turn while growing from 30% of rest", () => {
		const plans = planFor({ presetId: "spin-in", phase: "in" });

		expect(valuesOf({ plans, path: "transform.rotate" })).toEqual([-360, 0]);
		expect(valuesOf({ plans, path: "transform.scaleX" })).toEqual([0.3, 1]);
		expect(valuesOf({ plans, path: "transform.scaleY" })).toEqual([0.3, 1]);
		expect(pathsOf({ plans })).not.toContain("opacity");
	});

	test("the diagonal presets enter from their corner and leave through the opposite one", () => {
		const topLeftIn = planFor({ presetId: "diagonal-in-tl", phase: "in" });
		expect(valuesOf({ plans: topLeftIn, path: "transform.positionX" })).toEqual(
			[-566, 10],
		);
		expect(valuesOf({ plans: topLeftIn, path: "transform.positionY" })).toEqual(
			[-344, -20],
		);

		const topLeftOut = planFor({ presetId: "diagonal-in-tl", phase: "out" });
		expect(
			valuesOf({ plans: topLeftOut, path: "transform.positionX" }),
		).toEqual([10, 586]);
		expect(
			valuesOf({ plans: topLeftOut, path: "transform.positionY" }),
		).toEqual([-20, 304]);

		const bottomRightOut = planFor({
			presetId: "diagonal-in-br",
			phase: "out",
		});
		expect(
			valuesOf({ plans: bottomRightOut, path: "transform.positionX" }),
		).toEqual([10, -566]);
		expect(
			valuesOf({ plans: bottomRightOut, path: "transform.positionY" }),
		).toEqual([-20, -344]);
	});

	test("zoom bounce overshoots 8% past rest before settling", () => {
		const inPlans = planFor({ presetId: "zoom-bounce", phase: "in" });

		expect(timesOf({ plans: inPlans, path: "transform.scaleX" })).toEqual([
			0, 42_000, 60_000,
		]);
		expect(valuesOf({ plans: inPlans, path: "transform.scaleX" })).toEqual([
			0.5, 1.08, 1,
		]);
		expect(valuesOf({ plans: inPlans, path: "transform.scaleY" })).toEqual([
			0.5, 1.08, 1,
		]);
		expect(pathsOf({ plans: inPlans })).not.toContain("opacity");

		const outPlans = planFor({ presetId: "zoom-bounce", phase: "out" });

		expect(timesOf({ plans: outPlans, path: "transform.scaleX" })).toEqual([
			420_000, 438_000, 480_000,
		]);
		expect(valuesOf({ plans: outPlans, path: "transform.scaleX" })).toEqual([
			1, 1.08, 0.5,
		]);
	});

	test("tilt in leans 15 degrees in while fading in", () => {
		const plans = planFor({ presetId: "tilt-in", phase: "in" });

		expect(pathsOf({ plans })).toEqual(["transform.rotate", "opacity"]);
		expect(valuesOf({ plans, path: "transform.rotate" })).toEqual([-15, 0]);
		expect(valuesOf({ plans, path: "opacity" })).toEqual([0, 1]);
	});

	test("fade zoom pulls back from 120% of rest while fading in", () => {
		const plans = planFor({ presetId: "fade-zoom", phase: "in" });

		expect(pathsOf({ plans })).toEqual([
			"transform.scaleX",
			"transform.scaleY",
			"opacity",
		]);
		expect(valuesOf({ plans, path: "transform.scaleX" })).toEqual([1.2, 1]);
		expect(valuesOf({ plans, path: "transform.scaleY" })).toEqual([1.2, 1]);
		expect(valuesOf({ plans, path: "opacity" })).toEqual([0, 1]);
	});

	test("the new presets follow the clip's own resting values", () => {
		const resting: RestingValues = {
			positionX: 100,
			positionY: 50,
			scaleX: 2,
			scaleY: 2,
			rotate: 10,
			opacity: 1,
		};

		const spinIn = planFor({ presetId: "spin-in", phase: "in", resting });
		expect(valuesOf({ plans: spinIn, path: "transform.rotate" })).toEqual([
			-350, 10,
		]);
		expect(valuesOf({ plans: spinIn, path: "transform.scaleX" })).toEqual([
			0.6, 2,
		]);

		const fadeZoom = planFor({ presetId: "fade-zoom", phase: "in", resting });
		expect(valuesOf({ plans: fadeZoom, path: "transform.scaleX" })).toEqual([
			2.4, 2,
		]);

		const dropIn = planFor({ presetId: "drop-in", phase: "in", resting });
		expect(valuesOf({ plans: dropIn, path: "transform.positionY" })).toEqual([
			-220, 93.2, 50,
		]);
	});

	test("an animation longer than the clip is still clamped to the clip", () => {
		const plans = planFor({
			presetId: "drop-in",
			phase: "in",
			motionTicks: 600_000,
		});

		expect(timesOf({ plans, path: "transform.positionY" })).toEqual([
			0, 336_000, 480_000,
		]);
	});
});
