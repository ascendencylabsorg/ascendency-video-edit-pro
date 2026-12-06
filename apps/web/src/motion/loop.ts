/**
 * Turns a "loop" animation choice into keyframe plans that repeat for the whole
 * clip.
 *
 * Like planMotion this is pure: it only describes which property paths move,
 * when, and with what easing. A loop is a list of waves, one per moved path.
 * A two-sided wave runs rest -> peak -> rest -> trough -> rest over one period;
 * a one-sided wave runs rest -> peak -> rest.
 *
 * Times are MediaTime ticks (120_000 per second) relative to the clip start.
 */

import type { NormalizedCubicBezier } from "../animation/types";
import type { MotionKey, MotionPath, MotionPlan, RestingValues } from "./plan";

const TICKS_PER_SECOND = 120_000;

/**
 * How long one loop takes when the caller does not say. A preset may override
 * this through LOOP_PERIOD_SECONDS.
 */
export const DEFAULT_LOOP_PERIOD_SECONDS = 1;

/** Presets that loop faster or slower than the default period. */
export const LOOP_PERIOD_SECONDS: Partial<Record<LoopPresetId, number>> = {
	shake: 0.2,
	bounce: 0.6,
	breathe: 3,
};

/** Symmetric in/out easing; loops breathe rather than snap. */
export const EASE_IN_OUT_SINE: NormalizedCubicBezier = [0.37, 0, 0.63, 1];

export type LoopPresetId =
	"pulse" | "sway" | "float" | "wobble" | "shake" | "bounce" | "breathe";

export interface LoopPreset {
	id: LoopPresetId;
	label: string;
}

/** How much faster or slower the user wants a loop to run. */
export type LoopSpeedId = "slow" | "normal" | "fast";

export const LOOP_SPEEDS: readonly {
	id: LoopSpeedId;
	label: string;
	factor: number;
}[] = [
	{ id: "slow", label: "Slow", factor: 2 },
	{ id: "normal", label: "Normal", factor: 1 },
	{ id: "fast", label: "Fast", factor: 0.5 },
];

/** Which clips a loop lands on. */
export type LoopScopeId = "clip" | "track";

export const LOOP_SCOPES: readonly {
	id: LoopScopeId;
	label: string;
}[] = [
	{ id: "clip", label: "This clip" },
	{ id: "track", label: "Every clip on this track" },
];

export const LOOP_PRESETS: readonly LoopPreset[] = [
	{ id: "pulse", label: "Pulse" },
	{ id: "sway", label: "Sway" },
	{ id: "float", label: "Float" },
	{ id: "wobble", label: "Wobble" },
	{ id: "shake", label: "Shake" },
	{ id: "bounce", label: "Bounce" },
	{ id: "breathe", label: "Breathe" },
];

type WaveShape = "one-sided" | "two-sided";

/**
 * One animated path of a loop. "scale" multiplies the resting value to get the
 * peak; "offset" adds to it (peak and trough are absolute offsets/ratios).
 */
interface LoopWave {
	path: MotionPath;
	shape: WaveShape;
	kind: "scale" | "offset";
	peak: number;
	trough: number;
}

const LOOP_WAVES: Record<LoopPresetId, readonly LoopWave[]> = {
	pulse: [
		{
			path: "transform.scaleX",
			shape: "one-sided",
			kind: "scale",
			peak: 1.08,
			trough: 1.08,
		},
		{
			path: "transform.scaleY",
			shape: "one-sided",
			kind: "scale",
			peak: 1.08,
			trough: 1.08,
		},
	],
	sway: [
		{
			path: "transform.rotate",
			shape: "two-sided",
			kind: "offset",
			peak: 6,
			trough: -6,
		},
	],
	float: [
		// Positive Y is DOWN on this canvas, so the peak moves the clip up.
		{
			path: "transform.positionY",
			shape: "two-sided",
			kind: "offset",
			peak: -14,
			trough: 14,
		},
	],
	wobble: [
		{
			path: "transform.scaleX",
			shape: "one-sided",
			kind: "scale",
			peak: 1.04,
			trough: 1.04,
		},
		{
			path: "transform.rotate",
			shape: "two-sided",
			kind: "offset",
			peak: 4,
			trough: -4,
		},
	],
	shake: [
		{
			path: "transform.positionX",
			shape: "two-sided",
			kind: "offset",
			peak: 8,
			trough: -8,
		},
		{
			path: "transform.rotate",
			shape: "two-sided",
			kind: "offset",
			peak: 1.5,
			trough: -1.5,
		},
	],
	bounce: [
		// Negative Y is UP on this canvas, so the clip hops up and back down.
		{
			path: "transform.positionY",
			shape: "one-sided",
			kind: "offset",
			peak: -24,
			trough: -24,
		},
	],
	breathe: [
		{
			path: "transform.scaleX",
			shape: "one-sided",
			kind: "scale",
			peak: 1.03,
			trough: 1.03,
		},
		{
			path: "transform.scaleY",
			shape: "one-sided",
			kind: "scale",
			peak: 1.03,
			trough: 1.03,
		},
	],
};

const LOOP_PATH_ORDER: readonly MotionPath[] = [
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

type WavePoint = "rest" | "peak" | "trough";

interface ShapePoint {
	/** Fraction of the period where this point sits. */
	at: number;
	point: WavePoint;
}

const SHAPE_POINTS: Record<WaveShape, readonly ShapePoint[]> = {
	"two-sided": [
		{ at: 0, point: "rest" },
		{ at: 0.25, point: "peak" },
		{ at: 0.5, point: "rest" },
		{ at: 0.75, point: "trough" },
		{ at: 1, point: "rest" },
	],
	"one-sided": [
		{ at: 0, point: "rest" },
		{ at: 0.5, point: "peak" },
		{ at: 1, point: "rest" },
	],
};

/**
 * The period for a preset at a chosen speed, in MediaTime ticks.
 *
 * Speed multiplies the preset's period, so "slow" halves the tempo and "fast"
 * doubles it. Callers pass this straight to planLoop as periodTicks.
 */
export function loopPeriodTicks({
	presetId,
	speed,
}: {
	presetId: LoopPresetId;
	speed: LoopSpeedId;
}): number {
	const periodSeconds =
		LOOP_PERIOD_SECONDS[presetId] ?? DEFAULT_LOOP_PERIOD_SECONDS;
	const factor = LOOP_SPEEDS.find((option) => option.id === speed)?.factor ?? 1;
	return Math.round(periodSeconds * factor * TICKS_PER_SECOND);
}

/**
 * Plans the repeating keyframes for a loop preset.
 *
 * Only the paths the preset moves get a plan. Keys are laid down every quarter
 * (two-sided) or half (one-sided) period, and the clip always ends on a key so
 * a clip that stops mid-period finishes cleanly.
 */
export function planLoop({
	presetId,
	elementDuration,
	resting,
	periodTicks,
}: {
	presetId: LoopPresetId;
	elementDuration: number;
	resting: RestingValues;
	periodTicks?: number;
}): MotionPlan[] {
	if (!Number.isFinite(elementDuration) || elementDuration <= 0) {
		throw new RangeError("elementDuration must be a finite number above 0");
	}
	if (
		periodTicks !== undefined &&
		(!Number.isFinite(periodTicks) || periodTicks <= 0)
	) {
		throw new RangeError("periodTicks must be a finite number above 0");
	}

	const defaultPeriodSeconds =
		LOOP_PERIOD_SECONDS[presetId] ?? DEFAULT_LOOP_PERIOD_SECONDS;

	const period = Math.min(
		periodTicks ?? defaultPeriodSeconds * TICKS_PER_SECOND,
		elementDuration,
	);

	const plans: MotionPlan[] = [];
	for (const path of LOOP_PATH_ORDER) {
		const wave = LOOP_WAVES[presetId].find(
			(candidate) => candidate.path === path,
		);
		if (!wave) continue;

		plans.push({
			path,
			keys: loopKeys({
				wave,
				restingValue: resting[RESTING_KEY_FOR_PATH[path]],
				period,
				elementDuration,
			}),
		});
	}

	return plans;
}

/** Keys every quarter/half period, plus the clip-end key that closes the loop. */
function loopKeys({
	wave,
	restingValue,
	period,
	elementDuration,
}: {
	wave: LoopWave;
	restingValue: number;
	period: number;
	elementDuration: number;
}): MotionKey[] {
	const step = period / (wave.shape === "two-sided" ? 4 : 2);
	const keys: MotionKey[] = [];

	for (let index = 0; index * step < elementDuration; index++) {
		const time = Math.round(index * step);
		keys.push({
			time,
			value: roundValue({
				value: waveValueAt({ wave, restingValue, time: index * step, period }),
			}),
			easing: EASE_IN_OUT_SINE,
		});
	}

	keys.push({
		time: elementDuration,
		value: roundValue({
			value: waveValueAt({ wave, restingValue, time: elementDuration, period }),
		}),
		easing: "linear",
	});

	return keys;
}

/** The wave's value at any time, interpolated between its shape points. */
function waveValueAt({
	wave,
	restingValue,
	time,
	period,
}: {
	wave: LoopWave;
	restingValue: number;
	time: number;
	period: number;
}): number {
	const points = SHAPE_POINTS[wave.shape];
	const phase = (((time % period) + period) % period) / period;

	let from = points[0];
	let to = points[points.length - 1];
	for (let index = 1; index < points.length; index++) {
		const next = points[index];
		if (phase <= next.at) {
			from = points[index - 1];
			to = next;
			break;
		}
	}

	const span = to.at - from.at;
	const progress = span === 0 ? 0 : (phase - from.at) / span;
	const fromValue = pointValue({ wave, restingValue, point: from.point });
	const toValue = pointValue({ wave, restingValue, point: to.point });
	return fromValue + (toValue - fromValue) * progress;
}

/** Where a resting value, peak or trough sits in the wave. */
function pointValue({
	wave,
	restingValue,
	point,
}: {
	wave: LoopWave;
	restingValue: number;
	point: WavePoint;
}): number {
	if (point === "rest") {
		return restingValue;
	}

	const target = point === "peak" ? wave.peak : wave.trough;
	return wave.kind === "scale" ? restingValue * target : restingValue + target;
}

/** Values are rounded to four decimals so equal values compare exactly. */
function roundValue({ value }: { value: number }): number {
	const rounded = Math.round(value * 1e4) / 1e4;
	return rounded === 0 ? 0 : rounded;
}
