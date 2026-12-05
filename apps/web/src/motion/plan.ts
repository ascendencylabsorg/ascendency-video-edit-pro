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

/** How far above the resting pose the drop preset starts, as a fraction of height. */
const DROP_IN_HEIGHT = 0.25;

/** How far the drop preset overshoots past rest, as a fraction of height. */
const DROP_IN_OVERSHOOT = 0.04;

/** How far below the resting pose the rise preset starts, as a fraction of height. */
const RISE_UP_HEIGHT = 0.25;

/** Where spin in starts, as a fraction of the resting scale. */
const SPIN_IN_SCALE = 0.3;

/** How far spin in turns in from, in degrees. */
const SPIN_IN_ANGLE = 360;

/** How far the diagonal presets start off rest, as a fraction of the canvas. */
const DIAGONAL_INSET = 0.3;

/** Where zoom bounce starts, as a fraction of the resting scale. */
const ZOOM_BOUNCE_START_SCALE = 0.5;

/** How far zoom bounce pushes past rest. */
const ZOOM_BOUNCE_OVERSHOOT = 1.08;

/** How far tilt in leans in from, in degrees. */
const TILT_IN_ANGLE = 15;

/** Where fade zoom starts, as a multiple of the resting scale. */
const FADE_ZOOM_SCALE = 1.2;

/** Where squeeze tall starts, as a multiple of the resting scaleY. */
const SQUEEZE_TALL_SCALE = 0.1;

/** How far roll left and right start off rest, as a fraction of the width. */
const ROLL_SHIFT = 0.3;

/** How far roll left and right turn in from, in degrees. */
const ROLL_ANGLE = 90;

/** Where grow starts, as a multiple of the resting scale. */
const GROW_SCALE = 0.01;

/** Where shrink starts, as a multiple of the resting scale. */
const SHRINK_SCALE = 2;

/** How far tilt in (right) leans in from, in degrees. */
const TILT_IN_RIGHT_ANGLE = 15;

/** How far half spin turns in from, in degrees. */
const HALF_SPIN_ANGLE = 180;

/** Where stretch starts, as a multiple of the resting scale. */
const STRETCH_SCALE_X = 1.6;

/** Where stretch starts, as a multiple of the resting scaleY. */
const STRETCH_SCALE_Y = 0.6;

/** How far zoom from corner starts off rest, as a fraction of the canvas. */
const CORNER_ZOOM_INSET = 0.3;

/** Where zoom from corner starts, as a fraction of the resting scale. */
const CORNER_ZOOM_SCALE = 0.5;

/** How far slide zoom starts off rest, as a fraction of the width. */
const SLIDE_ZOOM_SHIFT = 0.5;

/** Where slide zoom starts, as a fraction of the resting scale. */
const SLIDE_ZOOM_SCALE = 0.6;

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
		const keys = keysFor({
			presetId,
			path,
			phase,
			startValue,
			restingValue,
			resting,
			canvas,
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
		case "drop-in":
			return {
				"transform.positionY":
					resting.positionY - DROP_IN_HEIGHT * canvas.height,
			};
		case "rise-up":
			return {
				"transform.positionY":
					resting.positionY + RISE_UP_HEIGHT * canvas.height,
			};
		case "spin-in":
			return {
				"transform.scaleX": resting.scaleX * SPIN_IN_SCALE,
				"transform.scaleY": resting.scaleY * SPIN_IN_SCALE,
				"transform.rotate": resting.rotate - SPIN_IN_ANGLE,
			};
		case "diagonal-in-tl":
			return {
				"transform.positionX":
					resting.positionX - side * DIAGONAL_INSET * canvas.width,
				"transform.positionY":
					resting.positionY - side * DIAGONAL_INSET * canvas.height,
				opacity: 0,
			};
		case "diagonal-in-br":
			return {
				"transform.positionX":
					resting.positionX + side * DIAGONAL_INSET * canvas.width,
				"transform.positionY":
					resting.positionY + side * DIAGONAL_INSET * canvas.height,
				opacity: 0,
			};
		case "zoom-bounce":
			return {
				"transform.scaleX": resting.scaleX * ZOOM_BOUNCE_START_SCALE,
				"transform.scaleY": resting.scaleY * ZOOM_BOUNCE_START_SCALE,
			};
		case "tilt-in":
			return {
				"transform.rotate": resting.rotate - TILT_IN_ANGLE,
				opacity: 0,
			};
		case "fade-zoom":
			return {
				"transform.scaleX": resting.scaleX * FADE_ZOOM_SCALE,
				"transform.scaleY": resting.scaleY * FADE_ZOOM_SCALE,
				opacity: 0,
			};
		case "squeeze-tall":
			return {
				"transform.scaleY": resting.scaleY * SQUEEZE_TALL_SCALE,
				opacity: 0,
			};
		case "roll-left":
			return {
				"transform.positionX":
					resting.positionX + side * ROLL_SHIFT * canvas.width,
				"transform.rotate": resting.rotate + side * ROLL_ANGLE,
				opacity: 0,
			};
		case "roll-right":
			return {
				"transform.positionX":
					resting.positionX - side * ROLL_SHIFT * canvas.width,
				"transform.rotate": resting.rotate - side * ROLL_ANGLE,
				opacity: 0,
			};
		case "grow":
			return {
				"transform.scaleX": resting.scaleX * GROW_SCALE,
				"transform.scaleY": resting.scaleY * GROW_SCALE,
			};
		case "shrink":
			return {
				"transform.scaleX": resting.scaleX * SHRINK_SCALE,
				"transform.scaleY": resting.scaleY * SHRINK_SCALE,
				opacity: 0,
			};
		case "tilt-in-right":
			return {
				"transform.rotate": resting.rotate + TILT_IN_RIGHT_ANGLE,
				opacity: 0,
			};
		case "diagonal-in-tr":
			return {
				"transform.positionX":
					resting.positionX + side * DIAGONAL_INSET * canvas.width,
				"transform.positionY":
					resting.positionY - side * DIAGONAL_INSET * canvas.height,
				opacity: 0,
			};
		case "diagonal-in-bl":
			return {
				"transform.positionX":
					resting.positionX - side * DIAGONAL_INSET * canvas.width,
				"transform.positionY":
					resting.positionY + side * DIAGONAL_INSET * canvas.height,
				opacity: 0,
			};
		case "half-spin":
			return {
				"transform.rotate": resting.rotate - HALF_SPIN_ANGLE,
				opacity: 0,
			};
		case "stretch":
			return {
				"transform.scaleX": resting.scaleX * STRETCH_SCALE_X,
				"transform.scaleY": resting.scaleY * STRETCH_SCALE_Y,
				opacity: 0,
			};
		case "corner-zoom":
			return {
				"transform.positionX":
					resting.positionX - side * CORNER_ZOOM_INSET * canvas.width,
				"transform.positionY":
					resting.positionY - side * CORNER_ZOOM_INSET * canvas.height,
				"transform.scaleX": resting.scaleX * CORNER_ZOOM_SCALE,
				"transform.scaleY": resting.scaleY * CORNER_ZOOM_SCALE,
				opacity: 0,
			};
		case "slide-zoom":
			return {
				"transform.positionX":
					resting.positionX + side * SLIDE_ZOOM_SHIFT * canvas.width,
				"transform.scaleX": resting.scaleX * SLIDE_ZOOM_SCALE,
				"transform.scaleY": resting.scaleY * SLIDE_ZOOM_SCALE,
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

/**
 * Picks the key layout a preset needs for one path: a bounce past rest where
 * the preset asks for one, otherwise a straight run.
 */
function keysFor({
	presetId,
	path,
	phase,
	startValue,
	restingValue,
	resting,
	canvas,
	duration,
	segmentStart,
	elementDuration,
}: {
	presetId: MotionPresetId;
	path: MotionPath;
	phase: MotionPhase;
	startValue: number;
	restingValue: number;
	resting: RestingValues;
	canvas: { width: number; height: number };
	duration: number;
	segmentStart: number;
	elementDuration: number;
}): MotionKey[] {
	const overshootValue = overshootValueOf({
		presetId,
		path,
		restingValue,
		resting,
		canvas,
	});
	if (overshootValue === undefined) {
		return twoKeys({
			phase,
			startValue,
			restingValue,
			duration,
			segmentStart,
			elementDuration,
		});
	}

	return overshootKeys({
		phase,
		startValue,
		overshootValue,
		restingValue,
		duration,
		segmentStart,
		elementDuration,
	});
}

/** The value a preset swings past rest to, for the paths that overshoot. */
function overshootValueOf({
	presetId,
	path,
	restingValue,
	resting,
	canvas,
}: {
	presetId: MotionPresetId;
	path: MotionPath;
	restingValue: number;
	resting: RestingValues;
	canvas: { width: number; height: number };
}): number | undefined {
	switch (presetId) {
		case "pop":
			return path === "opacity" ? undefined : restingValue * POP_OVERSHOOT;
		case "drop-in":
			return resting.positionY + DROP_IN_OVERSHOOT * canvas.height;
		case "zoom-bounce":
			return restingValue * ZOOM_BOUNCE_OVERSHOOT;
		default:
			return undefined;
	}
}

/** Runs from the start pose past rest, then settles onto the resting pose. */
function overshootKeys({
	phase,
	startValue,
	overshootValue,
	restingValue,
	duration,
	segmentStart,
	elementDuration,
}: {
	phase: MotionPhase;
	startValue: number;
	overshootValue: number;
	restingValue: number;
	duration: number;
	segmentStart: number;
	elementDuration: number;
}): MotionKey[] {
	if (phase === "in") {
		return [
			{
				time: 0,
				value: roundValue({ value: startValue }),
				easing: EASE_OUT,
			},
			{
				time: Math.round(duration * 0.7),
				value: roundValue({ value: overshootValue }),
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
			value: roundValue({ value: overshootValue }),
			easing: "linear",
		},
		{
			time: elementDuration,
			value: roundValue({ value: startValue }),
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
