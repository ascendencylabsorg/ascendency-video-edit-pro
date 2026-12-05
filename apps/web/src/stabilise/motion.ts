/**
 * Camera-motion estimation and path smoothing, ported from vid.stab
 * (https://github.com/georgmartius/vid.stab, GPL-2.0-or-later), the library
 * behind the stabiliser in Kdenlive and Shotcut.
 *
 * The port keeps vid.stab's "fields" detector: the frame is cut into a grid of
 * local blocks ("fields"), each field is matched against the next frame by an
 * exhaustive search, and the per-field results are combined with a median so a
 * few badly matched fields cannot steer the whole frame. Everything here is
 * pure: no DOM, no canvas, just numbers.
 */

/** Side of one motion field, in pixels. */
const FIELD_SIZE = 16;
/** Distance between neighbouring field origins, in pixels. */
const FIELD_STEP = 32;
/** Pixels ignored around every frame edge, so fields never hang off the frame. */
const FIELD_BORDER = 16;
/** How far a field is searched in each direction, in pixels. */
const SEARCH_RADIUS = 24;
/** Fields flatter than this luma contrast are textureless and are skipped. */
const MIN_CONTRAST = 0.1;
/** The global estimate needs at least this many usable fields. */
const MIN_FIELDS = 4;
/** Fields closer than this to the centre say nothing reliable about rotation. */
const MIN_ANGLE_RADIUS = 40;
/** Share of fields kept when the worst matches are dropped by SAD. */
const KEPT_FIELD_SHARE = 0.8;
/** Largest zoom the stabiliser will ask for, so the picture never crops in badly. */
export const MAX_ZOOM = 1.25;

/** Smoothing radius (in sampled frames) for each level CapCut offers. */
export const LEVELS = {
	recommended: 15,
	smooth: 30,
	"most-stable": 60,
} as const;

export type StabiliseLevel = keyof typeof LEVELS;

interface Frame {
	width: number;
	height: number;
	gray: Float32Array;
}

interface Field {
	/** Field origin in the previous frame. */
	x: number;
	y: number;
	/** Best match shift into the next frame, already subpixel. */
	dx: number;
	dy: number;
	/** Sum of absolute differences at the best integer shift. */
	sad: number;
}

export interface Motion {
	dx: number;
	dy: number;
	/** Rotation about the frame centre, in radians. */
	angle: number;
}

export interface Path {
	x: number[];
	y: number[];
	a: number[];
}

export interface Corrections {
	dx: number[];
	dy: number[];
	angle: number[];
}

/** Rec. 601 luma, as vid.stab's grayscale conversion does. */
export function toGray({
	rgba,
	width,
	height,
}: {
	rgba: Uint8ClampedArray | Uint8Array;
	width: number;
	height: number;
}): Float32Array {
	const gray = new Float32Array(width * height);
	for (let index = 0; index < gray.length; index += 1) {
		const offset = index * 4;
		gray[index] =
			(0.299 * (rgba[offset] ?? 0) +
				0.587 * (rgba[offset + 1] ?? 0) +
				0.114 * (rgba[offset + 2] ?? 0)) /
			255;
	}
	return gray;
}

function fieldOrigins({
	width,
	height,
}: {
	width: number;
	height: number;
}): Array<{ x: number; y: number }> {
	const origins: Array<{ x: number; y: number }> = [];
	const lastX = width - FIELD_BORDER - FIELD_SIZE;
	const lastY = height - FIELD_BORDER - FIELD_SIZE;
	for (let y = FIELD_BORDER; y <= lastY; y += FIELD_STEP) {
		for (let x = FIELD_BORDER; x <= lastX; x += FIELD_STEP) {
			origins.push({ x, y });
		}
	}
	return origins;
}

/** vid.stab skips flat fields: no texture means no trustworthy match. */
function fieldContrast({
	frame,
	origin,
}: {
	frame: Frame;
	origin: { x: number; y: number };
}): number {
	let min = Number.POSITIVE_INFINITY;
	let max = Number.NEGATIVE_INFINITY;
	for (let row = 0; row < FIELD_SIZE; row += 1) {
		const line = (origin.y + row) * frame.width + origin.x;
		for (let column = 0; column < FIELD_SIZE; column += 1) {
			const value = frame.gray[line + column] ?? 0;
			if (value < min) min = value;
			if (value > max) max = value;
		}
	}
	const sum = max + min;
	return sum > 0 ? (max - min) / sum : 0;
}

function sadAt({
	prev,
	next,
	origin,
	dx,
	dy,
}: {
	prev: Frame;
	next: Frame;
	origin: { x: number; y: number };
	dx: number;
	dy: number;
}): number {
	let total = 0;
	for (let row = 0; row < FIELD_SIZE; row += 1) {
		const prevLine = (origin.y + row) * prev.width + origin.x;
		const nextLine = (origin.y + row + dy) * next.width + origin.x + dx;
		for (let column = 0; column < FIELD_SIZE; column += 1) {
			total += Math.abs(
				(next.gray[nextLine + column] ?? 0) -
					(prev.gray[prevLine + column] ?? 0),
			);
		}
	}
	return total;
}

function canSearch({
	next,
	origin,
	dx,
	dy,
}: {
	next: Frame;
	origin: { x: number; y: number };
	dx: number;
	dy: number;
}): boolean {
	return (
		origin.x + dx >= 0 &&
		origin.y + dy >= 0 &&
		origin.x + dx + FIELD_SIZE <= next.width &&
		origin.y + dy + FIELD_SIZE <= next.height
	);
}

/**
 * Fits a parabola through the SAD values at `-1, 0, +1` and returns the offset
 * of its vertex, i.e. the subpixel shift between the sampled integer shifts.
 */
function parabolicOffset({
	before,
	centre,
	after,
}: {
	before: number;
	centre: number;
	after: number;
}): number {
	const denominator = before - 2 * centre + after;
	if (denominator <= 0) {
		return 0;
	}
	const offset = (0.5 * (before - after)) / denominator;
	return Number.isFinite(offset) ? Math.max(-0.5, Math.min(0.5, offset)) : 0;
}

/** Exhaustive block match for one field, then a subpixel parabola refinement. */
function matchField({
	prev,
	next,
	origin,
}: {
	prev: Frame;
	next: Frame;
	origin: { x: number; y: number };
}): Field | null {
	const rowSad = new Map<number, number>();
	let bestDx = 0;
	let bestDy = 0;
	let bestSad = Number.POSITIVE_INFINITY;

	for (let dy = -SEARCH_RADIUS; dy <= SEARCH_RADIUS; dy += 1) {
		for (let dx = -SEARCH_RADIUS; dx <= SEARCH_RADIUS; dx += 1) {
			if (!canSearch({ next, origin, dx, dy })) continue;
			const sad = sadAt({ prev, next, origin, dx, dy });
			rowSad.set(dy * 1000 + dx, sad);
			if (sad < bestSad) {
				bestSad = sad;
				bestDx = dx;
				bestDy = dy;
			}
		}
	}

	if (!Number.isFinite(bestSad)) {
		return null;
	}

	const sadAtShift = ({ dx, dy }: { dx: number; dy: number }) =>
		rowSad.get(dy * 1000 + dx) ?? Number.NaN;
	const left = sadAtShift({ dx: bestDx - 1, dy: bestDy });
	const right = sadAtShift({ dx: bestDx + 1, dy: bestDy });
	const up = sadAtShift({ dx: bestDx, dy: bestDy - 1 });
	const down = sadAtShift({ dx: bestDx, dy: bestDy + 1 });
	const offsetX =
		Number.isNaN(left) || Number.isNaN(right)
			? 0
			: parabolicOffset({ before: left, centre: bestSad, after: right });
	const offsetY =
		Number.isNaN(up) || Number.isNaN(down)
			? 0
			: parabolicOffset({ before: up, centre: bestSad, after: down });

	return {
		x: origin.x,
		y: origin.y,
		dx: bestDx + offsetX,
		dy: bestDy + offsetY,
		sad: bestSad,
	};
}

function median({ values }: { values: number[] }): number {
	if (values.length === 0) return 0;
	const sorted = [...values].sort((left, right) => left - right);
	const middle = Math.floor(sorted.length / 2);
	if (sorted.length % 2 === 1) {
		return sorted[middle] ?? 0;
	}
	return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

/** Wraps an angular difference into `(-π, π]`. */
function normalizeAngle({ angle }: { angle: number }): number {
	let wrapped = angle;
	while (wrapped > Math.PI) wrapped -= 2 * Math.PI;
	while (wrapped <= -Math.PI) wrapped += 2 * Math.PI;
	return wrapped;
}

function rotationOf({
	fields,
	width,
	height,
}: {
	fields: Field[];
	width: number;
	height: number;
}): number {
	const centreX = width / 2;
	const centreY = height / 2;
	const deltas: number[] = [];
	for (const field of fields) {
		const fieldX = field.x + FIELD_SIZE / 2;
		const fieldY = field.y + FIELD_SIZE / 2;
		const radius = Math.hypot(fieldX - centreX, fieldY - centreY);
		if (radius <= MIN_ANGLE_RADIUS) continue;
		const before = Math.atan2(fieldY - centreY, fieldX - centreX);
		const after = Math.atan2(
			fieldY + field.dy - centreY,
			fieldX + field.dx - centreX,
		);
		deltas.push(normalizeAngle({ angle: after - before }));
	}
	return median({ values: deltas });
}

/**
 * Estimates the global motion between two grayscale frames: median field shift
 * (worst matches dropped) and median rotation about the centre. Returns zero
 * motion when the frame has too little texture to trust.
 */
export function estimateMotion({
	prev,
	next,
	width,
	height,
}: {
	prev: Float32Array;
	next: Float32Array;
	width: number;
	height: number;
}): Motion {
	const previous: Frame = { width, height, gray: prev };
	const following: Frame = { width, height, gray: next };
	const fields: Field[] = [];

	for (const origin of fieldOrigins({ width, height })) {
		if (fieldContrast({ frame: previous, origin }) < MIN_CONTRAST) continue;
		const field = matchField({ prev: previous, next: following, origin });
		if (field) fields.push(field);
	}

	if (fields.length < MIN_FIELDS) {
		return { dx: 0, dy: 0, angle: 0 };
	}

	// The worst matches are usually occlusions or moving objects, not camera
	// motion, so drop the noisiest fifth before taking the median.
	const ranked = [...fields].sort((left, right) => left.sad - right.sad);
	const kept = ranked.slice(
		0,
		Math.max(MIN_FIELDS, Math.round(fields.length * KEPT_FIELD_SHARE)),
	);

	return {
		dx: median({ values: kept.map((field) => field.dx) }),
		dy: median({ values: kept.map((field) => field.dy) }),
		angle: rotationOf({ fields, width, height }),
	};
}

/**
 * Turns frame-to-frame motions into a camera path: the displacement of each
 * frame relative to the first, so `path.x[0]` is the first frame's own zero.
 */
export function accumulatePath({ motions }: { motions: Motion[] }): Path {
	const x: number[] = [0];
	const y: number[] = [0];
	const a: number[] = [0];
	for (const motion of motions) {
		x.push((x[x.length - 1] ?? 0) + motion.dx);
		y.push((y[y.length - 1] ?? 0) + motion.dy);
		a.push((a[a.length - 1] ?? 0) + motion.angle);
	}
	return { x, y, a };
}

function smoothSeries({
	values,
	radius,
}: {
	values: number[];
	radius: number;
}): number[] {
	if (radius <= 0 || values.length === 0) return [...values];
	// vid.stab's smoothing window is 2 * radius + 1 samples wide with a Gaussian
	// falloff of sigma = radius / 2; at the ends the window shrinks and the
	// remaining weights are renormalised, so the path stays put at the edges.
	const sigma = radius / 2;
	const weights: number[] = [];
	for (let offset = -radius; offset <= radius; offset += 1) {
		weights.push(Math.exp(-(offset * offset) / (2 * sigma * sigma)));
	}

	return values.map((_value, index) => {
		let weighted = 0;
		let total = 0;
		for (let offset = -radius; offset <= radius; offset += 1) {
			const sample = index + offset;
			if (sample < 0 || sample >= values.length) continue;
			const weight = weights[offset + radius] ?? 0;
			weighted += (values[sample] ?? 0) * weight;
			total += weight;
		}
		return total > 0 ? weighted / total : (values[index] ?? 0);
	});
}

/** Gaussian-smooths each channel of the camera path with the given radius. */
export function smoothPath({
	path,
	radius,
}: {
	path: Path;
	radius: number;
}): Path {
	return {
		x: smoothSeries({ values: path.x, radius }),
		y: smoothSeries({ values: path.y, radius }),
		a: smoothSeries({ values: path.a, radius }),
	};
}

/** Per-frame correction: how far the real camera strayed from the smooth path. */
export function corrections({
	path,
	smoothed,
}: {
	path: Path;
	smoothed: Path;
}): Corrections {
	const difference = ({
		smoothedValues,
		pathValues,
	}: {
		smoothedValues: number[];
		pathValues: number[];
	}) => pathValues.map((value, index) => (smoothedValues[index] ?? 0) - value);
	return {
		dx: difference({ smoothedValues: smoothed.x, pathValues: path.x }),
		dy: difference({ smoothedValues: smoothed.y, pathValues: path.y }),
		angle: difference({ smoothedValues: smoothed.a, pathValues: path.a }),
	};
}

/**
 * Smallest uniform scale (>= 1, capped) that keeps every corrected frame's
 * edges outside the canvas: enough for the worst sideways and vertical shift,
 * and enough for the corner of a rotated frame to stay out of view.
 */
export function zoomToCover({
	corrections,
	width,
	height,
}: {
	corrections: Corrections;
	width: number;
	height: number;
}): number {
	let maxX = 0;
	let maxY = 0;
	let maxAngle = 0;
	for (let index = 0; index < corrections.dx.length; index += 1) {
		maxX = Math.max(maxX, Math.abs(corrections.dx[index] ?? 0));
		maxY = Math.max(maxY, Math.abs(corrections.dy[index] ?? 0));
		maxAngle = Math.max(maxAngle, Math.abs(corrections.angle[index] ?? 0));
	}

	const scaleX = 1 + (2 * maxX) / width;
	const scaleY = 1 + (2 * maxY) / height;
	// A rotated rectangle has to grow by cos + sin (scaled by the frame's own
	// aspect) before it covers the unrotated frame again.
	const cosine = Math.cos(maxAngle);
	const sine = Math.sin(maxAngle);
	const scaleRotation = Math.max(
		(width * cosine + height * sine) / width,
		(width * sine + height * cosine) / height,
	);

	return Math.min(MAX_ZOOM, Math.max(1, scaleX, scaleY, scaleRotation));
}
