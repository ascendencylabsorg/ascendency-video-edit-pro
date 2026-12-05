/**
 * Turns a "combo" choice into keyframe plans for a clip.
 *
 * A combo is one move that spans the whole clip: it enters, settles and leaves
 * again, so a single choice covers both ends at once. Like planKenBurns this is
 * pure: it only describes which property paths move, when, and with what easing.
 *
 * Times are MediaTime ticks (120_000 per second) relative to the clip start.
 */

import { EASE_IN_OUT_SINE } from "./loop";
import type { MotionKey, MotionPath, MotionPlan, RestingValues } from "./plan";

const TICKS_PER_SECOND = 120_000;

/** Combos need room to read; a clip shorter than this gets no plan at all. */
export const COMBO_MIN_SECONDS = 0.3;

export type ComboPresetId =
	| "zoom-in-out"
	| "drop-settle"
	| "spin-in-out"
	| "rock"
	| "rise-fall"
	| "pulse-once"
	| "tilt-in-out"
	| "slide-through"
	| "fade-in-out"
	| "zoom-through"
	| "slide-up-through"
	| "pop-in-out"
	| "squeeze-in-out"
	| "drift"
	| "heartbeat"
	| "diagonal-through";

export interface ComboPreset {
	id: ComboPresetId;
	label: string;
}

export const COMBO_PRESETS: readonly ComboPreset[] = [
	{ id: "zoom-in-out", label: "Zoom in-out" },
	{ id: "drop-settle", label: "Drop and settle" },
	{ id: "spin-in-out", label: "Spin in-out" },
	{ id: "rock", label: "Rock" },
	{ id: "rise-fall", label: "Rise and fall" },
	{ id: "pulse-once", label: "Pulse once" },
	{ id: "tilt-in-out", label: "Tilt in-out" },
	{ id: "slide-through", label: "Slide through" },
	{ id: "fade-in-out", label: "Fade in-out" },
	{ id: "zoom-through", label: "Zoom through" },
	{ id: "slide-up-through", label: "Slide up through" },
	{ id: "pop-in-out", label: "Pop in-out" },
	{ id: "squeeze-in-out", label: "Squeeze in-out" },
	{ id: "drift", label: "Drift" },
	{ id: "heartbeat", label: "Heartbeat" },
	{ id: "diagonal-through", label: "Diagonal through" },
];

/** Which clips a combo lands on. */
export type ComboScopeId = "clip" | "track";

export const COMBO_SCOPES: readonly {
	id: ComboScopeId;
	label: string;
}[] = [
	{ id: "clip", label: "This clip" },
	{ id: "track", label: "Every clip on this track" },
];

/** How far the zoom combo pulls back from rest at either end. */
const ZOOM_SCALE = 0.6;

/** Where the drop combo starts above rest, as a fraction of canvas height. */
const DROP_HEIGHT = 0.25;

/** The small overshoot past rest where a drop comes to rest. */
const DROP_OVERSHOOT = 0.02;

/** How far the spin combo turns at either end, in degrees. */
const SPIN_ANGLE = 180;

/** How small the spin combo starts and ends, as a fraction of rest. */
const SPIN_SCALE = 0.5;

/** How far the rock combo swings either side of rest, in degrees. */
const ROCK_ANGLE = 6;

/** How far the rise combo starts below rest, as a fraction of canvas height. */
const RISE_HEIGHT = 0.15;

/** How far the pulse combo pushes past rest. */
const PULSE_SCALE = 1.15;

/** How far the tilt combo leans at either end, in degrees. */
const TILT_ANGLE = 15;

/** How far the slide combo travels at either end, as a fraction of canvas width. */
const SLIDE_WIDTH = 0.6;

/** How far the zoom-through combo pulls back before it arrives, as a fraction of rest. */
const ZOOM_THROUGH_PULL_BACK = 0.8;

/** How far the zoom-through combo pushes past rest as it leaves. */
const ZOOM_THROUGH_PUSH_IN = 1.2;

/** How far the slide-up-through combo starts below and ends above rest, as a fraction of canvas height. */
const SLIDE_UP_HEIGHT = 0.3;

/** How small the pop combo starts and ends, as a fraction of rest. */
const POP_SCALE = 0.3;

/** How far the pop combo overshoots rest on the way in and out. */
const POP_OVERSHOOT = 1.1;

/** How thin the squeeze combo starts and ends, as a fraction of rest. */
const SQUEEZE_SCALE = 0.1;

/** How far the drift combo wanders at either end, as a fraction of canvas width. */
const DRIFT_WIDTH = 0.05;

/** How far the heartbeat combo swells above rest on each beat. */
const HEARTBEAT_SCALE = 1.12;

/** How far the diagonal-through combo travels at either end, as a fraction of canvas width. */
const DIAGONAL_WIDTH = 0.3;

/** How far the diagonal-through combo travels at either end, as a fraction of canvas height. */
const DIAGONAL_HEIGHT = 0.3;

/** The animated property paths, in the order plans are returned. */
const COMBO_PATH_ORDER: readonly MotionPath[] = [
	"transform.positionX",
	"transform.positionY",
	"transform.scaleX",
	"transform.scaleY",
	"transform.rotate",
	"opacity",
];

/** One pose of a combo: where it sits in the clip and the value it holds. */
interface ComboPoint {
	/** Fraction of the clip, from 0 at the start to 1 at the end. */
	at: number;
	value: number;
}

type ComboPathValues = Partial<Record<MotionPath, readonly ComboPoint[]>>;

/**
 * Plans the keyframes a combo preset needs for a clip.
 *
 * Every plan runs from the clip start to the clip end. Only the paths the
 * preset moves get a plan; everything else stays untouched.
 *
 * A clip shorter than COMBO_MIN_SECONDS gets an empty plan, because the move
 * would be over before it read.
 */
export function planCombo({
	preset,
	durationTicks,
	resting,
	canvasSize,
}: {
	preset: ComboPresetId;
	durationTicks: number;
	resting: RestingValues;
	canvasSize: { width: number; height: number };
}): MotionPlan[] {
	if (!Number.isFinite(durationTicks)) {
		return [];
	}

	const duration = Math.round(durationTicks);
	if (duration < Math.round(COMBO_MIN_SECONDS * TICKS_PER_SECOND)) {
		return [];
	}

	const moved = comboValues({ preset, resting, canvasSize });

	const plans: MotionPlan[] = [];
	for (const path of COMBO_PATH_ORDER) {
		const points = moved[path];
		if (!points) continue;

		plans.push({ path, keys: comboKeys({ points, duration }) });
	}

	return plans;
}

/** Where each moved path sits through the clip, as fractions of its length. */
function comboValues({
	preset,
	resting,
	canvasSize,
}: {
	preset: ComboPresetId;
	resting: RestingValues;
	canvasSize: { width: number; height: number };
}): ComboPathValues {
	const pullBackX = resting.scaleX * ZOOM_SCALE;
	const pullBackY = resting.scaleY * ZOOM_SCALE;
	const spinStartX = resting.scaleX * SPIN_SCALE;
	const spinStartY = resting.scaleY * SPIN_SCALE;
	const pulsePeakX = resting.scaleX * PULSE_SCALE;
	const pulsePeakY = resting.scaleY * PULSE_SCALE;
	const dropStartY = resting.positionY - DROP_HEIGHT * canvasSize.height;
	const dropOvershootY = resting.positionY + DROP_OVERSHOOT * canvasSize.height;
	const riseStartY = resting.positionY + RISE_HEIGHT * canvasSize.height;
	const slideStartX = resting.positionX - SLIDE_WIDTH * canvasSize.width;
	const slideEndX = resting.positionX + SLIDE_WIDTH * canvasSize.width;
	const zoomThroughPullBackX = resting.scaleX * ZOOM_THROUGH_PULL_BACK;
	const zoomThroughPullBackY = resting.scaleY * ZOOM_THROUGH_PULL_BACK;
	const zoomThroughPushInX = resting.scaleX * ZOOM_THROUGH_PUSH_IN;
	const zoomThroughPushInY = resting.scaleY * ZOOM_THROUGH_PUSH_IN;
	const slideUpStartY = resting.positionY + SLIDE_UP_HEIGHT * canvasSize.height;
	const slideUpEndY = resting.positionY - SLIDE_UP_HEIGHT * canvasSize.height;
	const popStartX = resting.scaleX * POP_SCALE;
	const popStartY = resting.scaleY * POP_SCALE;
	const popOvershootX = resting.scaleX * POP_OVERSHOOT;
	const popOvershootY = resting.scaleY * POP_OVERSHOOT;
	const squeezeStartX = resting.scaleX * SQUEEZE_SCALE;
	const driftStartX = resting.positionX - DRIFT_WIDTH * canvasSize.width;
	const driftEndX = resting.positionX + DRIFT_WIDTH * canvasSize.width;
	const heartbeatPeakX = resting.scaleX * HEARTBEAT_SCALE;
	const heartbeatPeakY = resting.scaleY * HEARTBEAT_SCALE;
	const diagonalStartX = resting.positionX - DIAGONAL_WIDTH * canvasSize.width;
	const diagonalEndX = resting.positionX + DIAGONAL_WIDTH * canvasSize.width;
	const diagonalStartY =
		resting.positionY - DIAGONAL_HEIGHT * canvasSize.height;
	const diagonalEndY = resting.positionY + DIAGONAL_HEIGHT * canvasSize.height;

	switch (preset) {
		case "zoom-in-out":
			return {
				"transform.scaleX": [
					{ at: 0, value: pullBackX },
					{ at: 0.25, value: resting.scaleX },
					{ at: 0.75, value: resting.scaleX },
					{ at: 1, value: pullBackX },
				],
				"transform.scaleY": [
					{ at: 0, value: pullBackY },
					{ at: 0.25, value: resting.scaleY },
					{ at: 0.75, value: resting.scaleY },
					{ at: 1, value: pullBackY },
				],
				opacity: [
					{ at: 0, value: 0 },
					{ at: 0.25, value: 1 },
					{ at: 0.75, value: 1 },
					{ at: 1, value: 0 },
				],
			};
		case "drop-settle":
			return {
				"transform.positionY": [
					{ at: 0, value: dropStartY },
					{ at: 0.3, value: dropOvershootY },
					{ at: 0.45, value: resting.positionY },
					{ at: 1, value: resting.positionY },
				],
				opacity: [
					{ at: 0, value: 0 },
					{ at: 0.3, value: 1 },
					{ at: 1, value: 1 },
				],
			};
		case "spin-in-out":
			return {
				"transform.scaleX": [
					{ at: 0, value: spinStartX },
					{ at: 0.3, value: resting.scaleX },
					{ at: 0.7, value: resting.scaleX },
					{ at: 1, value: spinStartX },
				],
				"transform.scaleY": [
					{ at: 0, value: spinStartY },
					{ at: 0.3, value: resting.scaleY },
					{ at: 0.7, value: resting.scaleY },
					{ at: 1, value: spinStartY },
				],
				"transform.rotate": [
					{ at: 0, value: resting.rotate - SPIN_ANGLE },
					{ at: 0.3, value: resting.rotate },
					{ at: 0.7, value: resting.rotate },
					{ at: 1, value: resting.rotate + SPIN_ANGLE },
				],
			};
		case "rock":
			return {
				"transform.rotate": [
					{ at: 0, value: resting.rotate },
					{ at: 0.2, value: resting.rotate - ROCK_ANGLE },
					{ at: 0.4, value: resting.rotate + ROCK_ANGLE },
					{ at: 0.6, value: resting.rotate - ROCK_ANGLE },
					{ at: 0.8, value: resting.rotate + ROCK_ANGLE },
					{ at: 1, value: resting.rotate },
				],
			};
		case "rise-fall":
			return {
				"transform.positionY": [
					{ at: 0, value: riseStartY },
					{ at: 0.3, value: resting.positionY },
					{ at: 0.7, value: resting.positionY },
					{ at: 1, value: riseStartY },
				],
				opacity: [
					{ at: 0, value: 0 },
					{ at: 0.3, value: 1 },
					{ at: 0.7, value: 1 },
					{ at: 1, value: 0 },
				],
			};
		case "pulse-once":
			return {
				"transform.scaleX": [
					{ at: 0, value: resting.scaleX },
					{ at: 0.5, value: pulsePeakX },
					{ at: 1, value: resting.scaleX },
				],
				"transform.scaleY": [
					{ at: 0, value: resting.scaleY },
					{ at: 0.5, value: pulsePeakY },
					{ at: 1, value: resting.scaleY },
				],
			};
		case "tilt-in-out":
			return {
				"transform.rotate": [
					{ at: 0, value: resting.rotate - TILT_ANGLE },
					{ at: 0.3, value: resting.rotate },
					{ at: 0.7, value: resting.rotate },
					{ at: 1, value: resting.rotate + TILT_ANGLE },
				],
				opacity: [
					{ at: 0, value: 0 },
					{ at: 0.3, value: 1 },
					{ at: 0.7, value: 1 },
					{ at: 1, value: 0 },
				],
			};
		case "slide-through":
			return {
				"transform.positionX": [
					{ at: 0, value: slideStartX },
					{ at: 0.3, value: resting.positionX },
					{ at: 0.7, value: resting.positionX },
					{ at: 1, value: slideEndX },
				],
			};
		case "fade-in-out":
			return {
				opacity: [
					{ at: 0, value: 0 },
					{ at: 0.25, value: 1 },
					{ at: 0.75, value: 1 },
					{ at: 1, value: 0 },
				],
			};
		case "zoom-through":
			return {
				"transform.scaleX": [
					{ at: 0, value: zoomThroughPullBackX },
					{ at: 0.3, value: resting.scaleX },
					{ at: 0.7, value: resting.scaleX },
					{ at: 1, value: zoomThroughPushInX },
				],
				"transform.scaleY": [
					{ at: 0, value: zoomThroughPullBackY },
					{ at: 0.3, value: resting.scaleY },
					{ at: 0.7, value: resting.scaleY },
					{ at: 1, value: zoomThroughPushInY },
				],
				opacity: [
					{ at: 0, value: 0 },
					{ at: 0.3, value: 1 },
					{ at: 0.7, value: 1 },
					{ at: 1, value: 0 },
				],
			};
		case "slide-up-through":
			return {
				"transform.positionY": [
					{ at: 0, value: slideUpStartY },
					{ at: 0.3, value: resting.positionY },
					{ at: 0.7, value: resting.positionY },
					{ at: 1, value: slideUpEndY },
				],
			};
		case "pop-in-out":
			return {
				"transform.scaleX": [
					{ at: 0, value: popStartX },
					{ at: 0.2, value: popOvershootX },
					{ at: 0.3, value: resting.scaleX },
					{ at: 0.7, value: resting.scaleX },
					{ at: 0.8, value: popOvershootX },
					{ at: 1, value: popStartX },
				],
				"transform.scaleY": [
					{ at: 0, value: popStartY },
					{ at: 0.2, value: popOvershootY },
					{ at: 0.3, value: resting.scaleY },
					{ at: 0.7, value: resting.scaleY },
					{ at: 0.8, value: popOvershootY },
					{ at: 1, value: popStartY },
				],
			};
		case "squeeze-in-out":
			return {
				"transform.scaleX": [
					{ at: 0, value: squeezeStartX },
					{ at: 0.3, value: resting.scaleX },
					{ at: 0.7, value: resting.scaleX },
					{ at: 1, value: squeezeStartX },
				],
				opacity: [
					{ at: 0, value: 0 },
					{ at: 0.3, value: 1 },
					{ at: 0.7, value: 1 },
					{ at: 1, value: 0 },
				],
			};
		case "drift":
			return {
				"transform.positionX": [
					{ at: 0, value: driftStartX },
					{ at: 1, value: driftEndX },
				],
			};
		case "heartbeat":
			return {
				"transform.scaleX": [
					{ at: 0, value: resting.scaleX },
					{ at: 0.15, value: heartbeatPeakX },
					{ at: 0.3, value: resting.scaleX },
					{ at: 0.45, value: heartbeatPeakX },
					{ at: 0.6, value: resting.scaleX },
					{ at: 1, value: resting.scaleX },
				],
				"transform.scaleY": [
					{ at: 0, value: resting.scaleY },
					{ at: 0.15, value: heartbeatPeakY },
					{ at: 0.3, value: resting.scaleY },
					{ at: 0.45, value: heartbeatPeakY },
					{ at: 0.6, value: resting.scaleY },
					{ at: 1, value: resting.scaleY },
				],
			};
		case "diagonal-through":
			return {
				"transform.positionX": [
					{ at: 0, value: diagonalStartX },
					{ at: 0.3, value: resting.positionX },
					{ at: 0.7, value: resting.positionX },
					{ at: 1, value: diagonalEndX },
				],
				"transform.positionY": [
					{ at: 0, value: diagonalStartY },
					{ at: 0.3, value: resting.positionY },
					{ at: 0.7, value: resting.positionY },
					{ at: 1, value: diagonalEndY },
				],
			};
	}
}

/**
 * Lays the poses onto the clip as integer ticks, eased in and out so the move
 * breathes instead of snapping. A pose that rounds onto the previous tick
 * replaces it, so each path's times stay strictly increasing.
 */
function comboKeys({
	points,
	duration,
}: {
	points: readonly ComboPoint[];
	duration: number;
}): MotionKey[] {
	const keys: MotionKey[] = [];
	for (let index = 0; index < points.length; index++) {
		const point = points[index];
		if (!point) continue;

		const time = Math.round(point.at * duration);
		const key: MotionKey = {
			time,
			value: roundValue({ value: point.value }),
			easing: index === points.length - 1 ? "linear" : EASE_IN_OUT_SINE,
		};

		const previous = keys[keys.length - 1];
		if (previous && previous.time === key.time) {
			keys[keys.length - 1] = key;
			continue;
		}
		keys.push(key);
	}

	return keys;
}

/** Values are rounded to four decimals so equal values compare exactly. */
function roundValue({ value }: { value: number }): number {
	const rounded = Math.round(value * 1e4) / 1e4;
	return rounded === 0 ? 0 : rounded;
}
