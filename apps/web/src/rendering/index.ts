import type { ParamValues } from "@/params";

export interface Transform {
	scaleX: number;
	scaleY: number;
	position: {
		x: number;
		y: number;
	};
	rotate: number;
	flipX?: boolean;
	flipY?: boolean;
	crop?: CropFractions;
}

/** Crop insets as fractions of the source picture, each in `0..0.9`. */
export type CropFractions = {
	left: number;
	right: number;
	top: number;
	bottom: number;
};

export type BlendMode =
	| "normal"
	| "darken"
	| "multiply"
	| "color-burn"
	| "lighten"
	| "screen"
	| "plus-lighter"
	| "color-dodge"
	| "overlay"
	| "soft-light"
	| "hard-light"
	| "difference"
	| "exclusion"
	| "hue"
	| "saturation"
	| "color"
	| "luminosity";

export function buildTransformFromParams({
	params,
}: {
	params: ParamValues;
}): Transform {
	return {
		scaleX: readNumberParam({ params, key: "transform.scaleX", fallback: 1 }),
		scaleY: readNumberParam({ params, key: "transform.scaleY", fallback: 1 }),
		position: {
			x: readNumberParam({ params, key: "transform.positionX", fallback: 0 }),
			y: readNumberParam({ params, key: "transform.positionY", fallback: 0 }),
		},
		rotate: readNumberParam({ params, key: "transform.rotate", fallback: 0 }),
		flipX: params["transform.flipX"] === true,
		flipY: params["transform.flipY"] === true,
		crop: normaliseCrop({
			left: readNumberParam({ params, key: "transform.cropLeft", fallback: 0 }),
			right: readNumberParam({
				params,
				key: "transform.cropRight",
				fallback: 0,
			}),
			top: readNumberParam({ params, key: "transform.cropTop", fallback: 0 }),
			bottom: readNumberParam({
				params,
				key: "transform.cropBottom",
				fallback: 0,
			}),
		}),
	};
}

const MAX_CROP_SIDE = 0.9;

/**
 * Crop params are edited as percentages; the renderer needs fractions. Each
 * inset is clamped to 90% and opposing insets are scaled back so they never
 * sum past 95% (which would invert the picture).
 */
export function normaliseCrop({
	left,
	right,
	top,
	bottom,
}: CropFractions): CropFractions {
	const clamp = (percent: number) =>
		Number.isFinite(percent)
			? Math.min(Math.max(percent / 100, 0), MAX_CROP_SIDE)
			: 0;
	const clampPair = ({ a, b }: { a: number; b: number }) => {
		const clampedA = clamp(a);
		const clampedB = clamp(b);
		if (clampedA + clampedB <= 0.95) {
			return { a: clampedA, b: clampedB };
		}
		const scale = 0.95 / (clampedA + clampedB);
		return { a: clampedA * scale, b: clampedB * scale };
	};
	const horizontal = clampPair({ a: left, b: right });
	const vertical = clampPair({ a: top, b: bottom });
	return {
		left: horizontal.a,
		right: horizontal.b,
		top: vertical.a,
		bottom: vertical.b,
	};
}

/** A clip shows mirrored when exactly one of a negative scale and its flip switch applies. */
export function combineFlip({
	negativeScale,
	flipped,
}: {
	negativeScale: boolean;
	flipped: boolean;
}): boolean {
	return negativeScale !== flipped;
}

export function readOpacityFromParams({
	params,
}: {
	params: ParamValues;
}): number {
	return readNumberParam({ params, key: "opacity", fallback: 1 });
}

export function readBlendModeFromParams({
	params,
}: {
	params: ParamValues;
}): BlendMode {
	const value = params.blendMode;
	return typeof value === "string" && isBlendMode(value) ? value : "normal";
}

function readNumberParam({
	params,
	key,
	fallback,
}: {
	params: ParamValues;
	key: string;
	fallback: number;
}): number {
	const value = params[key];
	return typeof value === "number" ? value : fallback;
}

function isBlendMode(value: string): value is BlendMode {
	return (
		value === "normal" ||
		value === "darken" ||
		value === "multiply" ||
		value === "color-burn" ||
		value === "lighten" ||
		value === "screen" ||
		value === "plus-lighter" ||
		value === "color-dodge" ||
		value === "overlay" ||
		value === "soft-light" ||
		value === "hard-light" ||
		value === "difference" ||
		value === "exclusion" ||
		value === "hue" ||
		value === "saturation" ||
		value === "color" ||
		value === "luminosity"
	);
}
