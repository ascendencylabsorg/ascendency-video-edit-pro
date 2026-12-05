import { describe, expect, test } from "bun:test";
import type { MotionPath, MotionPlan, RestingValues } from "../plan";
import { planMotion } from "../plan";
import {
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

/** The new presets this order adds, in display order. */
const NEW_PRESETS = [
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
	"squeeze-tall": { "transform.scaleY": 0.1, opacity: 0 },
	"roll-left": {
		"transform.positionX": 586,
		"transform.rotate": 90,
		opacity: 0,
	},
	"roll-right": {
		"transform.positionX": -566,
		"transform.rotate": -90,
		opacity: 0,
	},
	grow: { "transform.scaleX": 0.01, "transform.scaleY": 0.01 },
	shrink: { "transform.scaleX": 2, "transform.scaleY": 2, opacity: 0 },
	"tilt-in-right": { "transform.rotate": 15, opacity: 0 },
	"diagonal-in-tr": {
		"transform.positionX": 586,
		"transform.positionY": -344,
		opacity: 0,
	},
	"diagonal-in-bl": {
		"transform.positionX": -566,
		"transform.positionY": 304,
		opacity: 0,
	},
	"half-spin": { "transform.rotate": -180, opacity: 0 },
	stretch: { "transform.scaleX": 1.6, "transform.scaleY": 0.6, opacity: 0 },
	"corner-zoom": {
		"transform.positionX": -566,
		"transform.positionY": -344,
		"transform.scaleX": 0.5,
		"transform.scaleY": 0.5,
		opacity: 0,
	},
	"slide-zoom": {
		"transform.positionX": 970,
		"transform.scaleX": 0.6,
		"transform.scaleY": 0.6,
		opacity: 0,
	},
};

/** Where each preset ends when it moves out (slides and rolls mirror). */
const OUT_OFF_POSE: Record<NewPresetId, Partial<Record<MotionPath, number>>> = {
	...IN_OFF_POSE,
	"roll-left": {
		"transform.positionX": -566,
		"transform.rotate": -90,
		opacity: 0,
	},
	"roll-right": {
		"transform.positionX": 586,
		"transform.rotate": 90,
		opacity: 0,
	},
	"diagonal-in-tr": {
		"transform.positionX": -566,
		"transform.positionY": 304,
		opacity: 0,
	},
	"diagonal-in-bl": {
		"transform.positionX": 586,
		"transform.positionY": -344,
		opacity: 0,
	},
	"corner-zoom": {
		"transform.positionX": 586,
		"transform.positionY": 304,
		"transform.scaleX": 0.5,
		"transform.scaleY": 0.5,
		opacity: 0,
	},
	"slide-zoom": {
		"transform.positionX": -950,
		"transform.scaleX": 0.6,
		"transform.scaleY": 0.6,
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

describe("twelve more memory presets", () => {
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

	test("roll left enters from the right and leaves to the left, turning 90 degrees", () => {
		const inPlans = planFor({ presetId: "roll-left", phase: "in" });
		expect(pathsOf({ plans: inPlans })).toEqual([
			"transform.positionX",
			"transform.rotate",
			"opacity",
		]);
		expect(valuesOf({ plans: inPlans, path: "transform.positionX" })).toEqual([
			586, 10,
		]);
		expect(valuesOf({ plans: inPlans, path: "transform.rotate" })).toEqual([
			90, 0,
		]);

		const outPlans = planFor({ presetId: "roll-left", phase: "out" });
		expect(valuesOf({ plans: outPlans, path: "transform.positionX" })).toEqual([
			10, -566,
		]);
		expect(valuesOf({ plans: outPlans, path: "transform.rotate" })).toEqual([
			0, -90,
		]);
	});

	test("slide zoom starts 50% of the width off rest and scaled to 60%", () => {
		const plans = planFor({ presetId: "slide-zoom", phase: "in" });

		expect(valuesOf({ plans, path: "transform.positionX" })).toEqual([970, 10]);
		expect(valuesOf({ plans, path: "transform.scaleX" })).toEqual([0.6, 1]);
		expect(valuesOf({ plans, path: "transform.scaleY" })).toEqual([0.6, 1]);
	});

	test("grow moves only the scale, leaving opacity at rest", () => {
		const plans = planFor({ presetId: "grow", phase: "in" });

		expect(pathsOf({ plans })).toEqual([
			"transform.scaleX",
			"transform.scaleY",
		]);
		expect(valuesOf({ plans, path: "transform.scaleX" })).toEqual([0.01, 1]);
		expect(valuesOf({ plans, path: "transform.scaleY" })).toEqual([0.01, 1]);
	});

	test("squeeze tall moves only scaleY and opacity", () => {
		const plans = planFor({ presetId: "squeeze-tall", phase: "in" });

		expect(pathsOf({ plans })).toEqual(["transform.scaleY", "opacity"]);
		expect(valuesOf({ plans, path: "transform.scaleY" })).toEqual([0.1, 1]);
	});

	test("every new preset except grow fades in from zero opacity", () => {
		for (const presetId of NEW_PRESETS) {
			const plans = planFor({ presetId, phase: "in" });
			const opacity = plans.find((plan) => plan.path === "opacity");

			if (presetId === "grow") {
				expect(opacity).toBeUndefined();
				continue;
			}
			expect(opacity?.keys[0].value).toBe(0);
		}
	});

	test("lists the twelve new presets last, in order", () => {
		expect(MOTION_PRESETS).toHaveLength(36);
		expect(MOTION_PRESETS.slice(-12).map((preset) => preset.id)).toEqual([
			...NEW_PRESETS,
		]);
	});
});
