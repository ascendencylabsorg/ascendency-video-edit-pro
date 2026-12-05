/**
 * Turns an "in"/"out" animation choice into keyframe plans for a clip.
 *
 * E1 (this file) is pure: it takes a preset id and the clip's resting values
 * and returns plans describing which property paths move, when, and with what
 * easing. Writing them onto the clip is a separate order.
 *
 * Times are MediaTime ticks (120_000 per second) relative to the clip start.
 */

import type { NormalizedCubicBezier } from "../animation/types";
import {
	DEFAULT_MOTION_SECONDS,
	EASE_IN,
	EASE_OUT,
	type MotionPhase,
	type MotionPresetId,
} from "./presets";

const TICKS_PER_SECOND = 120_000;

/** Which clips an in/out animation lands on. */
export type MotionScopeId = "clip" | "track";

export const MOTION_SCOPES: readonly {
	id: MotionScopeId;
	label: string;
}[] = [
	{ id: "clip", label: "This clip" },
	{ id: "track", label: "Every clip on this track" },
];

/** The animated property paths, in the order plans are returned. */
export type MotionPath =
	| "transform.positionX"
	| "transform.positionY"
	| "transform.scaleX"
	| "transform.scaleY"
	| "transform.rotate"
	| "opacity";

export interface MotionKey {
	time: number;
	value: number;
	/** Applies to the segment STARTING at this key. */
	easing: NormalizedCubicBezier | "linear";
}

export interface MotionPlan {
	path: MotionPath;
	keys: MotionKey[];
}

export interface RestingValues {
	positionX: number;
	positionY: number;
	scaleX: number;
	scaleY: number;
	rotate: number;
	opacity: number;
}

const MOTION_PATH_ORDER: readonly MotionPath[] = [
	"transform.positionX",
	"transform.positionY",
	"transform.scaleX",
	"transform.scaleY",
	"transform.rotate",
	"opacity",
];

const RESTING_KEY_FOR_PATH: Record<MotionPath, keyof RestingValues> = {
	"transform.positionX": "positionX",
	"transform.positionY": "positionY",
	"transform.scaleX": "scaleX",
	"transform.scaleY": "scaleY",
	"transform.rotate": "rotate",
	opacity: "opacity",
};

/** How far the pop overshoots the resting scale. */
const POP_OVERSHOOT = 1.1;

/** Where pop starts (moving in) and ends (moving out). */
const POP_START_SCALE = 0.3;

/**
 * Plans the keyframes an "in" or "out" animation needs for a clip.
 *
 * Only the paths the preset uses get a plan; everything else stays untouched.
 * The animation is clamped to the clip so it never runs past the end.
 */
export function planMotion({
	presetId,
	phase,
	elementDuration,
	motionTicks,
	resting,
	canvas,
}: {
	presetId: MotionPresetId;
	phase: MotionPhase;
	elementDuration: number;
	motionTicks?: number;
	resting: RestingValues;
	canvas: { width: number; height: number };
}): MotionPlan[] {
	if (!Number.isFinite(elementDuration) || elementDuration <= 0) {
		throw new RangeError("elementDuration must be a finite number above 0");
	}
	if (
		motionTicks !== undefined &&
		(!Number.isFinite(motionTicks) || motionTicks <= 0)
	) {
		throw new RangeError("motionTicks must be a finite number above 0");
	}
	if (
		!Number.isFinite(canvas.width) ||
		canvas.width <= 0 ||
		!Number.isFinite(canvas.height) ||
		canvas.height <= 0
	) {
		throw new RangeError(
			"canvas width and height must be finite numbers above 0",
		);
	}

	const duration = Math.round(
		Math.min(
			motionTicks ?? DEFAULT_MOTION_SECONDS * TICKS_PER_SECOND,
			elementDuration,
		),
	);
	const segmentStart = elementDuration - duration;

	const starts = startValues({ presetId, phase, resting, canvas });

	const plans: MotionPlan[] = [];
	for (const path of MOTION_PATH_ORDER) {
		const startValue = starts[path];
		if (startValue === undefined) continue;

		const restingValue = resting[RESTING_KEY_FOR_PATH[path]];
		const keys =
			presetId === "pop" && path !== "opacity"
				? popScaleKeys({
						phase,
						restingValue,
						duration,
						segmentStart,
						elementDuration,
					})
				: twoKeys({
						phase,
						startValue,
						restingValue,
						duration,
						segmentStart,
						elementDuration,
					});

		plans.push({ path, keys: normalizeKeys({ keys }) });
	}

	return plans;
}

/**
 * The off-pose of the animation: for "in" it is where the clip comes from, for
 * "out" where it goes. A slide moves the way its name says in both phases, so
 * "slide left" enters from the right and leaves to the left.
 */
function startValues({
	presetId,
	phase,
	resting,
	canvas,
}: {
	presetId: MotionPresetId;
	phase: MotionPhase;
	resting: RestingValues;
	canvas: { width: number; height: number };
}): Partial<Record<MotionPath, number>> {
	const side = phase === "in" ? 1 : -1;
	switch (presetId) {
		case "fade":
			return { opacity: 0 };
		case "slide-left":
			return {
				"transform.positionX": resting.positionX + side * canvas.width,
			};
		case "slide-right":
			return {
				"transform.positionX": resting.positionX - side * canvas.width,
			};
		case "slide-up":
			return {
				"transform.positionY": resting.positionY + side * canvas.height,
			};
		case "slide-down":
			return {
				"transform.positionY": resting.positionY - side * canvas.height,
			};
		case "zoom":
			return {
				"transform.scaleX": resting.scaleX * 0.5,
				"transform.scaleY": resting.scaleY * 0.5,
				opacity: 0,
			};
		case "pop":
			return {
				"transform.scaleX": resting.scaleX * POP_START_SCALE,
				"transform.scaleY": resting.scaleY * POP_START_SCALE,
				opacity: 0,
			};
		case "spin":
			return {
				"transform.scaleX": resting.scaleX * 0.5,
				"transform.scaleY": resting.scaleY * 0.5,
				"transform.rotate": resting.rotate - 180,
				opacity: 0,
			};
		case "zoom-out":
			return {
				"transform.scaleX": resting.scaleX * 1.5,
				"transform.scaleY": resting.scaleY * 1.5,
				opacity: 0,
			};
		case "rotate":
			return {
				"transform.rotate": resting.rotate - 90,
				"transform.scaleX": resting.scaleX * 0.8,
				"transform.scaleY": resting.scaleY * 0.8,
				opacity: 0,
			};
		case "swing":
			return {
				"transform.rotate": resting.rotate - 15,
				opacity: 0,
			};
		case "fade-left":
			return {
				"transform.positionX": resting.positionX + side * canvas.width * 0.15,
				opacity: 0,
			};
		case "fade-right":
			return {
				"transform.positionX": resting.positionX - side * canvas.width * 0.15,
				opacity: 0,
			};
		case "fade-up":
			return {
				"transform.positionY": resting.positionY + side * canvas.height * 0.15,
				opacity: 0,
			};
		case "fade-down":
			return {
				"transform.positionY": resting.positionY - side * canvas.height * 0.15,
				opacity: 0,
			};
		case "squeeze":
			return {
				"transform.scaleX": resting.scaleX * 0.1,
				opacity: 0,
			};
	}
}

/** A straight run from the start pose to the resting pose (or back). */
function twoKeys({
	phase,
	startValue,
	restingValue,
	duration,
	segmentStart,
	elementDuration,
}: {
	phase: MotionPhase;
	startValue: number;
	restingValue: number;
	duration: number;
	segmentStart: number;
	elementDuration: number;
}): MotionKey[] {
	if (phase === "in") {
		return [
			{ time: 0, value: roundValue({ value: startValue }), easing: EASE_OUT },
			{
				time: duration,
				value: roundValue({ value: restingValue }),
				easing: "linear",
			},
		];
	}

	return [
		{
			time: segmentStart,
			value: roundValue({ value: restingValue }),
			easing: EASE_IN,
		},
		{
			time: elementDuration,
			value: roundValue({ value: startValue }),
			easing: "linear",
		},
	];
}

/** Pop overshoots past the resting scale before settling onto it. */
function popScaleKeys({
	phase,
	restingValue,
	duration,
	segmentStart,
	elementDuration,
}: {
	phase: MotionPhase;
	restingValue: number;
	duration: number;
	segmentStart: number;
	elementDuration: number;
}): MotionKey[] {
	if (phase === "in") {
		return [
			{
				time: 0,
				value: roundValue({ value: restingValue * POP_START_SCALE }),
				easing: EASE_OUT,
			},
			{
				time: Math.round(duration * 0.7),
				value: roundValue({ value: restingValue * POP_OVERSHOOT }),
				easing: "linear",
			},
			{
				time: duration,
				value: roundValue({ value: restingValue }),
				easing: "linear",
			},
		];
	}

	return [
		{
			time: segmentStart,
			value: roundValue({ value: restingValue }),
			easing: EASE_IN,
		},
		{
			time: segmentStart + Math.round(duration * 0.3),
			value: roundValue({ value: restingValue * POP_OVERSHOOT }),
			easing: "linear",
		},
		{
			time: elementDuration,
			value: roundValue({ value: restingValue * POP_START_SCALE }),
			easing: "linear",
		},
	];
}

/**
 * Drops keys that land on the same tick as the one before (possible only when
 * the animation is shorter than a couple of ticks), keeping the later key so
 * times stay strictly increasing.
 */
function normalizeKeys({ keys }: { keys: MotionKey[] }): MotionKey[] {
	const out: MotionKey[] = [];
	for (const key of keys) {
		const previous = out[out.length - 1];
		if (previous && previous.time === key.time) {
			out[out.length - 1] = key;
			continue;
		}
		out.push(key);
	}
	return out;
}

/** Values are rounded to four decimals so equal values compare exactly. */
function roundValue({ value }: { value: number }): number {
	const rounded = Math.round(value * 1e4) / 1e4;
	return rounded === 0 ? 0 : rounded;
}
