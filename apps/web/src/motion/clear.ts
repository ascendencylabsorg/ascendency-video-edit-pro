/**
 * Removes the motion the preset sections wrote onto a clip.
 *
 * Motion lives on the same keyframe channels as hand-authored animation, so
 * clearing it means dropping exactly the six paths the motion presets
 * animate and leaving every other channel (volume, effect params, ...) alone.
 */

import { getChannel } from "@/animation";
import type { ElementAnimations } from "@/animation/types";
import type { MotionPath } from "./plan";

/** The animated property paths, in the order the motion plans use them. */
export const MOTION_PATHS: readonly MotionPath[] = [
	"transform.positionX",
	"transform.positionY",
	"transform.scaleX",
	"transform.scaleY",
	"transform.rotate",
	"opacity",
];

const MOTION_PATH_SET: ReadonlySet<string> = new Set(MOTION_PATHS);

/** True when any motion path still holds at least one keyframe. */
export function hasMotion({
	animations,
}: {
	animations: ElementAnimations | undefined;
}): boolean {
	return MOTION_PATHS.some((propertyPath) => {
		const channel = getChannel({ animations, propertyPath });
		return (channel?.keys.length ?? 0) > 0;
	});
}

/**
 * Ids of the elements on a track that still hold motion, in timeline order.
 * Pure: reads the list, returns a new array, never reorders the input.
 */
export function motionElementIds({
	elements,
}: {
	elements: readonly {
		id: string;
		startTime: number;
		animations?: ElementAnimations;
	}[];
}): string[] {
	return elements
		.filter((element) => hasMotion({ animations: element.animations }))
		.sort((left, right) => left.startTime - right.startTime)
		.map((element) => element.id);
}

/**
 * Returns a new animations map without the motion paths. The kept channels are
 * passed through by reference, the input is never mutated, and an element that
 * only had motion ends up with no animations at all.
 */
export function withoutMotion({
	animations,
}: {
	animations: ElementAnimations | undefined;
}): ElementAnimations | undefined {
	if (!animations) {
		return undefined;
	}

	const remaining = Object.entries(animations).filter(
		([propertyPath]) => !MOTION_PATH_SET.has(propertyPath),
	);
	if (remaining.length === 0) {
		return undefined;
	}

	return Object.fromEntries(remaining);
}
