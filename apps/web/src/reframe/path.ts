import { clamp } from "@/utils/math";

/**
 * Auto reframe path maths.
 *
 * The idea is Google AutoFlip's: find the salient subject on sparse frames,
 * then solve one smooth camera path per shot and crop around it.
 * Ported from mediapipe/examples/desktop/autoflip (Apache-2.0).
 * https://github.com/google-ai-edge/mediapipe/tree/master/mediapipe/examples/desktop/autoflip
 */

/** Target aspect ratios an auto reframe can produce, as width / height. */
export const ASPECTS = {
	"9:16": 9 / 16,
	"1:1": 1,
	"4:5": 4 / 5,
} as const;

export type ReframeAspect = keyof typeof ASPECTS;

/** What camera tracking keeps framed: the top of the silhouette, or all of it. */
export type CameraTarget = "head" | "body";

/** Fixed zoom camera tracking adds on top of the clip filling the canvas. */
export const TRACK_ZOOM: Record<CameraTarget, number> = { head: 2, body: 1.4 };

/** A segmentation mask: one foreground probability per pixel. */
export interface ProbabilityMask {
	data: ArrayLike<number>;
	width: number;
	height: number;
}

export interface MaskCentroid {
	/** Horizontal centre of the subject in 0..1 across the frame. */
	x: number;
	/** Vertical centre of the subject in 0..1 down the frame. */
	y: number;
	/** Total foreground probability the centroid was taken over. */
	weight: number;
}

/** Pixels below this probability are background, not subject. */
const PROBABILITY_THRESHOLD = 0.5;
/** A subject lighter than this is noise, not a subject. */
const MIN_WEIGHT = 0.01;
/** Default half-width of the still window, as a fraction of frame width. */
const DEFAULT_DEAD_ZONE = 0.08;
/** Default Gaussian smoothing radius, in samples. */
const DEFAULT_RADIUS = 8;
/** Fastest the camera may pan, as a fraction of frame width per sample. */
const MAX_STEP = 0.15;
const CENTRE = 0.5;

/**
 * Probability-weighted centre of the subject, measured at pixel centres so a
 * subject filling the right quarter of the frame reads as x = 0.875. Returns
 * null when the mask carries too little weight to be a subject at all.
 */
export function maskCentroid({
	mask,
}: {
	mask: ProbabilityMask;
}): MaskCentroid | null {
	const { data, width, height } = mask;
	let weight = 0;
	let weightedX = 0;
	let weightedY = 0;

	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const probability = data[y * width + x];
			if (!(probability > PROBABILITY_THRESHOLD)) continue;
			weight += probability;
			weightedX += probability * ((x + 0.5) / width);
			weightedY += probability * ((y + 0.5) / height);
		}
	}

	if (weight < MIN_WEIGHT) return null;
	return { x: weightedX / weight, y: weightedY / weight, weight };
}

/** A point in the frame, as fractions 0..1 from the top left. */
export interface FramePoint {
	x: number;
	y: number;
}

/** The outside edges of the subject, as fractions 0..1 of the frame. */
export interface MaskBounds {
	left: number;
	right: number;
	top: number;
	bottom: number;
}

/** How far down from the top of the subject the head band reaches, as a share of its height. */
const HEAD_BAND = 0.22;

/**
 * The rectangle the subject occupies, measured at pixel edges so a subject
 * filling the right quarter reads as left = 0.75, right = 1. Returns null when
 * no pixel reaches the subject threshold.
 */
export function maskBounds({
	mask,
}: {
	mask: ProbabilityMask;
}): MaskBounds | null {
	const { data, width, height } = mask;
	let minX = width;
	let maxX = -1;
	let minY = height;
	let maxY = -1;

	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			if (!(data[y * width + x] >= PROBABILITY_THRESHOLD)) continue;
			minX = Math.min(minX, x);
			maxX = Math.max(maxX, x);
			minY = Math.min(minY, y);
			maxY = Math.max(maxY, y);
		}
	}

	if (maxX < minX) return null;
	return {
		left: minX / width,
		right: (maxX + 1) / width,
		top: minY / height,
		bottom: (maxY + 1) / height,
	};
}

/**
 * Unweighted centre of the pixels in the top band of the silhouette — the
 * head, for a standing person. The band runs from the subject's top edge down
 * 22% of its height. Returns null when the mask has no subject.
 */
export function headCentroid({
	mask,
}: {
	mask: ProbabilityMask;
}): FramePoint | null {
	const bounds = maskBounds({ mask });
	if (!bounds) return null;

	const bandEnd = bounds.top + HEAD_BAND * (bounds.bottom - bounds.top);
	const { data, width, height } = mask;
	let count = 0;
	let sumX = 0;
	let sumY = 0;

	for (let y = 0; y < height; y++) {
		const rowCentre = (y + 0.5) / height;
		if (rowCentre < bounds.top || rowCentre > bandEnd) continue;
		for (let x = 0; x < width; x++) {
			if (!(data[y * width + x] >= PROBABILITY_THRESHOLD)) continue;
			count += 1;
			sumX += x + 0.5;
			sumY += y + 0.5;
		}
	}

	if (count === 0) return null;
	return { x: sumX / count / width, y: sumY / count / height };
}

/**
 * The point camera tracking keeps at the canvas centre: the head of the
 * silhouette, or the centre of the whole body. Null when nothing is detected.
 */
export function targetCentre({
	mask,
	target,
}: {
	mask: ProbabilityMask;
	target: CameraTarget;
}): FramePoint | null {
	if (target === "head") return headCentroid({ mask });

	const bounds = maskBounds({ mask });
	if (!bounds) return null;
	return {
		x: (bounds.left + bounds.right) / 2,
		y: (bounds.top + bounds.bottom) / 2,
	};
}

/**
 * The position offset, in canvas pixels, that puts `centre` at the canvas
 * centre without uncovering an edge. `displayed` is how large the clip is
 * drawn on the canvas at its current scale; `canvas` is the canvas size.
 */
export function panToCentre({
	centre,
	displayed,
	canvas,
}: {
	centre: number;
	displayed: number;
	canvas: number;
}): number {
	const wanted = -(centre - CENTRE) * displayed;
	const limit = Math.max(0, (displayed - canvas) / 2);
	return clamp({ value: wanted, min: -limit, max: limit });
}

/**
 * Fills samples where no subject was found by carrying the last known centre
 * forward, and the first known centre backward. A clip with no subject at all
 * gets the frame centre.
 */
export function fillGaps({ points }: { points: (number | null)[] }): number[] {
	const firstKnown = points.find((point) => point !== null);
	let last = firstKnown ?? CENTRE;

	const filled: number[] = [];
	for (const point of points) {
		if (point !== null) last = point;
		filled.push(last);
	}
	return filled;
}

/** Symmetric Gaussian blur of a series, clamping at both ends. */
function gaussianSmooth({
	values,
	radius,
}: {
	values: number[];
	radius: number;
}): number[] {
	if (radius <= 0 || values.length === 0) return [...values];

	const sigma = radius / 2;
	const taps: number[] = [];
	for (let offset = -radius; offset <= radius; offset++) {
		taps.push(Math.exp(-(offset * offset) / (2 * sigma * sigma)));
	}
	const total = taps.reduce((sum, tap) => sum + tap, 0);

	return values.map((_value, index) => {
		let sum = 0;
		for (let offset = -radius; offset <= radius; offset++) {
			const clamped = Math.min(values.length - 1, Math.max(0, index + offset));
			sum += values[clamped] * taps[offset + radius];
		}
		return sum / total;
	});
}

/**
 * The camera motion AutoFlip calls its smooth path: hold still while the
 * subject stays within `deadZone` of the current centre, otherwise pan towards
 * it at no more than `MAX_STEP` per sample, then Gaussian smooth the result so
 * the crop never jerks. Returns one centre per input sample.
 */
export function solvePath({
	xs,
	deadZone = DEFAULT_DEAD_ZONE,
	radius = DEFAULT_RADIUS,
}: {
	xs: number[];
	deadZone?: number;
	radius?: number;
}): number[] {
	if (xs.length === 0) return [];

	let centre = xs[0];
	const held = xs.map((target) => {
		const delta = target - centre;
		if (Math.abs(delta) > deadZone) {
			centre += Math.sign(delta) * Math.min(Math.abs(delta), MAX_STEP);
		}
		return centre;
	});

	return gaussianSmooth({ values: held, radius });
}

/**
 * The crop window that keeps `centreX` in the middle of a target aspect, as
 * fractions of the source frame. A wider target than the source would need a
 * window wider than the frame, so it clamps to the whole frame.
 */
export function cropWindow({
	centreX,
	sourceAspect,
	targetAspect,
}: {
	centreX: number;
	sourceAspect: number;
	targetAspect: number;
}): { left: number; width: number } {
	const width = Math.min(1, targetAspect / sourceAspect);
	const left = Math.min(Math.max(centreX - width / 2, 0), 1 - width);
	return { left, width };
}
