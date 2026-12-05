/**
 * Reads a clip's resting transform values from its flat param keys.
 *
 * E1's planMotion needs to know where the clip sits before it can plan an
 * animation from (or to) somewhere else. Params are the source of truth; this
 * just maps the six keys the motion paths animate onto RestingValues and
 * falls back to the neutral pose when a key is missing or unusable.
 */

import type { RestingValues } from "./plan";

const RESTING_DEFAULTS: RestingValues = {
	positionX: 0,
	positionY: 0,
	scaleX: 1,
	scaleY: 1,
	rotate: 0,
	opacity: 1,
};

const PARAM_KEY_FOR_RESTING: Record<keyof RestingValues, string> = {
	positionX: "transform.positionX",
	positionY: "transform.positionY",
	scaleX: "transform.scaleX",
	scaleY: "transform.scaleY",
	rotate: "transform.rotate",
	opacity: "opacity",
};

/**
 * Returns the values the clip rests at, using neutral defaults for any param
 * that is missing or is not a finite number.
 */
export function restingValuesOf({
	params,
}: {
	params: Record<string, unknown> | undefined;
}): RestingValues {
	const read = (field: keyof RestingValues): number => {
		const value = params?.[PARAM_KEY_FOR_RESTING[field]];
		if (typeof value !== "number" || !Number.isFinite(value)) {
			return RESTING_DEFAULTS[field];
		}
		return value;
	};

	return {
		positionX: read("positionX"),
		positionY: read("positionY"),
		scaleX: read("scaleX"),
		scaleY: read("scaleY"),
		rotate: read("rotate"),
		opacity: read("opacity"),
	};
}
