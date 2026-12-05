/**
 * Turns a "Ken Burns" choice into keyframe plans for a clip.
 *
 * This is the classic photo move: one slow zoom or pan that runs exactly once
 * from the clip start to the clip end, so the still image feels alive.
 *
 * Like planMotion and planLoop this is pure: it only describes which property
 * paths move, when, and with what easing.
 *
 * Times are MediaTime ticks (120_000 per second) relative to the clip start.
 */

import type { MotionKey, MotionPath, MotionPlan, RestingValues } from "./plan";

export type KenBurnsPresetId =
	| "zoom-in"
	| "zoom-out"
	| "pan-left"
	| "pan-right"
	| "pan-up"
	| "pan-down";

export interface KenBurnsPreset {
	id: KenBurnsPresetId;
	label: string;
}

export const KEN_BURNS_PRESETS: readonly KenBurnsPreset[] = [
	{ id: "zoom-in", label: "Zoom in" },
	{ id: "zoom-out", label: "Zoom out" },
	{ id: "pan-left", label: "Pan left" },
	{ id: "pan-right", label: "Pan right" },
	{ id: "pan-up", label: "Pan up" },
	{ id: "pan-down", label: "Pan down" },
];

/** How far a zoom travels past the resting scale. */
export const KEN_BURNS_SCALE = 1.15;

/** How far a pan travels either side of rest, in canvas px. */
export const KEN_BURNS_PAN = 60;

/** The animated property paths, in the order plans are returned. */
const KEN_BURNS_PATH_ORDER: readonly MotionPath[] = [
	"transform.positionX",
	"transform.positionY",
	"transform.scaleX",
	"transform.scaleY",
	"transform.rotate",
	"opacity",
];

/**
 * Plans the two keyframes a Ken Burns preset needs: one at the clip start and
 * one at the clip end, with linear easing so the move holds a constant speed.
 *
 * Only the paths the preset moves get a plan; everything else stays untouched.
 */
export function planKenBurns({
	presetId,
	elementDuration,
	resting,
}: {
	presetId: KenBurnsPresetId;
	elementDuration: number;
	resting: RestingValues;
}): MotionPlan[] {
	if (!Number.isFinite(elementDuration) || elementDuration <= 0) {
		throw new RangeError("elementDuration must be a finite number above 0");
	}

	const moved = movedValues({ presetId, resting });

	const plans: MotionPlan[] = [];
	for (const path of KEN_BURNS_PATH_ORDER) {
		const values = moved[path];
		if (!values) continue;

		plans.push({ path, keys: twoKeys({ values, elementDuration }) });
	}

	return plans;
}

/**
 * Where each moved path starts and ends. The pan presets also hold the scale
 * above rest so the picture never shows its edges while it drifts.
 */
function movedValues({
	presetId,
	resting,
}: {
	presetId: KenBurnsPresetId;
	resting: RestingValues;
}): Partial<Record<MotionPath, { from: number; to: number }>> {
	const zoomedScaleX = resting.scaleX * KEN_BURNS_SCALE;
	const zoomedScaleY = resting.scaleY * KEN_BURNS_SCALE;

	switch (presetId) {
		case "zoom-in":
			return {
				"transform.scaleX": { from: resting.scaleX, to: zoomedScaleX },
				"transform.scaleY": { from: resting.scaleY, to: zoomedScaleY },
			};
		case "zoom-out":
			return {
				"transform.scaleX": { from: zoomedScaleX, to: resting.scaleX },
				"transform.scaleY": { from: zoomedScaleY, to: resting.scaleY },
			};
		case "pan-left":
			return {
				"transform.positionX": {
					from: resting.positionX + KEN_BURNS_PAN,
					to: resting.positionX - KEN_BURNS_PAN,
				},
				"transform.scaleX": { from: zoomedScaleX, to: zoomedScaleX },
				"transform.scaleY": { from: zoomedScaleY, to: zoomedScaleY },
			};
		case "pan-right":
			return {
				"transform.positionX": {
					from: resting.positionX - KEN_BURNS_PAN,
					to: resting.positionX + KEN_BURNS_PAN,
				},
				"transform.scaleX": { from: zoomedScaleX, to: zoomedScaleX },
				"transform.scaleY": { from: zoomedScaleY, to: zoomedScaleY },
			};
		// Positive Y points down, so moving up means ending above the resting Y.
		case "pan-up":
			return {
				"transform.positionY": {
					from: resting.positionY + KEN_BURNS_PAN,
					to: resting.positionY - KEN_BURNS_PAN,
				},
				"transform.scaleX": { from: zoomedScaleX, to: zoomedScaleX },
				"transform.scaleY": { from: zoomedScaleY, to: zoomedScaleY },
			};
		case "pan-down":
			return {
				"transform.positionY": {
					from: resting.positionY - KEN_BURNS_PAN,
					to: resting.positionY + KEN_BURNS_PAN,
				},
				"transform.scaleX": { from: zoomedScaleX, to: zoomedScaleX },
				"transform.scaleY": { from: zoomedScaleY, to: zoomedScaleY },
			};
	}
}

/** A constant-speed run from the clip start to the clip end. */
function twoKeys({
	values,
	elementDuration,
}: {
	values: { from: number; to: number };
	elementDuration: number;
}): MotionKey[] {
	return [
		{ time: 0, value: roundValue({ value: values.from }), easing: "linear" },
		{
			time: elementDuration,
			value: roundValue({ value: values.to }),
			easing: "linear",
		},
	];
}

/** Values are rounded to four decimals so equal values compare exactly. */
function roundValue({ value }: { value: number }): number {
	const rounded = Math.round(value * 1e4) / 1e4;
	return rounded === 0 ? 0 : rounded;
}
