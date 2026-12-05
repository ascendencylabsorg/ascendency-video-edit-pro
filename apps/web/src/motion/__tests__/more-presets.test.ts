import { describe, expect, test } from "bun:test";
import type { MotionPath, MotionPlan, RestingValues } from "../plan";
import { planMotion } from "../plan";
import type { MotionPhase, MotionPresetId } from "../presets";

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

/** The new presets this order adds, in display order. */
const NEW_PRESETS = [
	"zoom-out",
	"rotate",
	"swing",
	"fade-left",
	"fade-right",
	"fade-up",
	"fade-down",
	"squeeze",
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
	"zoom-out": {
		"transform.scaleX": 1.5,
		"transform.scaleY": 1.5,
		opacity: 0,
	},
	rotate: {
		"transform.scaleX": 0.8,
		"transform.scaleY": 0.8,
		"transform.rotate": -90,
		opacity: 0,
	},
	swing: { "transform.rotate": -15, opacity: 0 },
	"fade-left": { "transform.positionX": 298, opacity: 0 },
	"fade-right": { "transform.positionX": -278, opacity: 0 },
	"fade-up": { "transform.positionY": 142, opacity: 0 },
	"fade-down": { "transform.positionY": -182, opacity: 0 },
	squeeze: { "transform.scaleX": 0.1, opacity: 0 },
};

/** Where each preset ends when it moves out (slides and fades mirror). */
const OUT_OFF_POSE: Record<NewPresetId, Partial<Record<MotionPath, number>>> = {
	...IN_OFF_POSE,
	"fade-left": { "transform.positionX": -278, opacity: 0 },
	"fade-right": { "transform.positionX": 298, opacity: 0 },
	"fade-up": { "transform.positionY": -182, opacity: 0 },
	"fade-down": { "transform.positionY": 142, opacity: 0 },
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

describe("more memory presets", () => {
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

					expect(values).toHaveLength(2);
					if (phase === "in") {
						expect(values[0]).toBeCloseTo(offValue, 6);
						expect(values[1]).toBeCloseTo(restingValue, 6);
					} else {
						expect(values[0]).toBeCloseTo(restingValue, 6);
						expect(values[1]).toBeCloseTo(offValue, 6);
					}
				}
			}
		}
	});

	test("fade-left enters from the right and leaves to the left by 15% of the canvas", () => {
		const inPlans = planFor({ presetId: "fade-left", phase: "in" });
		expect(valuesOf({ plans: inPlans, path: "transform.positionX" })).toEqual([
			298, 10,
		]);

		const outPlans = planFor({ presetId: "fade-left", phase: "out" });
		expect(valuesOf({ plans: outPlans, path: "transform.positionX" })).toEqual([
			10, -278,
		]);
	});

	test("fade-up enters from below by 15% of the canvas height", () => {
		const plans = planFor({ presetId: "fade-up", phase: "in" });

		expect(valuesOf({ plans, path: "transform.positionY" })).toEqual([
			142, -20,
		]);
	});

	test("squeeze moves only scaleX and opacity", () => {
		const plans = planFor({ presetId: "squeeze", phase: "in" });

		expect(pathsOf({ plans })).toEqual(["transform.scaleX", "opacity"]);
		expect(valuesOf({ plans, path: "transform.scaleX" })).toEqual([0.1, 1]);
	});

	test("swing moves only rotate and opacity", () => {
		const plans = planFor({ presetId: "swing", phase: "in" });

		expect(pathsOf({ plans })).toEqual(["transform.rotate", "opacity"]);
		expect(valuesOf({ plans, path: "transform.rotate" })).toEqual([-15, 0]);
	});

	test("every new preset fades in from zero opacity", () => {
		for (const presetId of NEW_PRESETS) {
			const plans = planFor({ presetId, phase: "in" });

			expect(valuesOf({ plans, path: "opacity" })[0]).toBe(0);
		}
	});
});
