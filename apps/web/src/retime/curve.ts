import type { RetimeConfig, SpeedCurve } from "@/timeline";
import { clampRetimeRate } from "@/retime/rate";

/**
 * Rows in the source -> clip time table. Finer than a single playback pass needs
 * so that a clip playing a *slice* of a curve (after a split, i.e. a windowed
 * curve) integrates the same `1 / rate` function on its own grid and still lands
 * within a media tick of the parent clip: trapezoid error falls with the square
 * of the step, and 256 steps left a ~400-tick (3 ms) gap between the halves.
 */
export const CURVE_TABLE_STEPS = 8192;

interface CurveTable {
	sourceTimes: number[];
	clipTimes: number[];
}

const curveTables = new WeakMap<SpeedCurve, CurveTable>();

/** True when a retime config carries a curve that should drive time mapping. */
export function retimeHasUsableCurve({
	retime,
}: {
	retime?: RetimeConfig;
}): boolean {
	return isUsableCurve({ curve: retime?.curve });
}

/**
 * A curve is usable when it has 2-10 finite positive speed points over a
 * finite positive source span. Anything else falls back to the constant rate.
 */
export function isUsableCurve({ curve }: { curve?: SpeedCurve }): boolean {
	if (!curve) return false;

	const { points, sourceSpan, window } = curve;
	if (!Array.isArray(points)) return false;
	if (points.length < 2 || points.length > 10) return false;
	if (!Number.isFinite(sourceSpan) || sourceSpan <= 0) return false;
	if (window !== undefined) {
		if (!Array.isArray(window) || window.length !== 2) return false;
		const [w0, w1] = window;
		if (!Number.isFinite(w0) || !Number.isFinite(w1)) return false;
		if (!(w0 >= 0 && w0 < w1 && w1 <= 1)) return false;
	}

	return points.every((point) => Number.isFinite(point) && point > 0);
}

/** Speed multiplier at a source time, linearly interpolated between points. */
export function curveRateAtSource({
	curve,
	sourceTime,
}: {
	curve: SpeedCurve;
	sourceTime: number;
}): number {
	const { points, sourceSpan } = curve;
	const u = Math.min(Math.max(sourceTime / sourceSpan, 0), 1);
	const [w0, w1] = curve.window ?? [0, 1];
	const uu = w0 + u * (w1 - w0);
	const position = uu * (points.length - 1);
	const lowerIndex = Math.min(Math.floor(position), points.length - 2);
	const blend = position - lowerIndex;
	const lowerRate = points[lowerIndex] ?? 1;
	const upperRate = points[lowerIndex + 1] ?? lowerRate;

	return clampRetimeRate({ rate: lowerRate + (upperRate - lowerRate) * blend });
}

/**
 * Trapezoid-integrated source -> clip time table, memoised per curve object.
 * clipTimes[k] is the clip time when the source has played through
 * sourceTimes[k].
 */
export function buildCurveTable({ curve }: { curve: SpeedCurve }): CurveTable {
	const cached = curveTables.get(curve);
	if (cached) return cached;

	const { sourceSpan } = curve;
	const step = sourceSpan / CURVE_TABLE_STEPS;
	const sourceTimes: number[] = [0];
	const clipTimes: number[] = [0];
	let clipTime = 0;

	for (let k = 1; k <= CURVE_TABLE_STEPS; k++) {
		const sourceTime = k * step;
		const previousRate = curveRateAtSource({
			curve,
			sourceTime: sourceTime - step,
		});
		const rate = curveRateAtSource({ curve, sourceTime });
		clipTime += (step * (1 / previousRate + 1 / rate)) / 2;
		sourceTimes.push(sourceTime);
		clipTimes.push(clipTime);
	}

	const table: CurveTable = { sourceTimes, clipTimes };
	curveTables.set(curve, table);
	return table;
}

/** Clip time at which the source reaches `sourceTime`. */
export function curveClipTimeAtSource({
	curve,
	sourceTime,
}: {
	curve: SpeedCurve;
	sourceTime: number;
}): number {
	const { sourceSpan } = curve;
	if (sourceTime <= 0) {
		return sourceTime / curveRateAtSource({ curve, sourceTime: 0 });
	}

	const table = buildCurveTable({ curve });
	const lastIndex = table.clipTimes.length - 1;
	const lastClipTime = table.clipTimes[lastIndex];
	if (sourceTime >= sourceSpan) {
		const tailRate = curveRateAtSource({ curve, sourceTime: sourceSpan });
		return lastClipTime + (sourceTime - sourceSpan) / tailRate;
	}

	let low = 0;
	let high = lastIndex;
	while (high - low > 1) {
		const mid = (low + high) >> 1;
		if (table.sourceTimes[mid] <= sourceTime) {
			low = mid;
		} else {
			high = mid;
		}
	}

	const lowerSource = table.sourceTimes[low];
	const upperSource = table.sourceTimes[high];
	const lowerClip = table.clipTimes[low];
	const upperClip = table.clipTimes[high];
	if (upperSource <= lowerSource) return lowerClip;

	const blend = (sourceTime - lowerSource) / (upperSource - lowerSource);
	return lowerClip + (upperClip - lowerClip) * blend;
}

/** Exact inverse of curveClipTimeAtSource. */
export function curveSourceTimeAtClip({
	curve,
	clipTime,
}: {
	curve: SpeedCurve;
	clipTime: number;
}): number {
	const { sourceSpan } = curve;
	if (clipTime <= 0) {
		return clipTime * curveRateAtSource({ curve, sourceTime: 0 });
	}

	const table = buildCurveTable({ curve });
	const lastIndex = table.clipTimes.length - 1;
	const lastClipTime = table.clipTimes[lastIndex];
	if (clipTime >= lastClipTime) {
		const tailRate = curveRateAtSource({ curve, sourceTime: sourceSpan });
		return sourceSpan + (clipTime - lastClipTime) * tailRate;
	}

	let low = 0;
	let high = lastIndex;
	while (high - low > 1) {
		const mid = (low + high) >> 1;
		if (table.clipTimes[mid] <= clipTime) {
			low = mid;
		} else {
			high = mid;
		}
	}

	const lowerClip = table.clipTimes[low];
	const upperClip = table.clipTimes[high];
	const lowerSource = table.sourceTimes[low];
	const upperSource = table.sourceTimes[high];
	if (upperClip <= lowerClip) return lowerSource;

	const blend = (clipTime - lowerClip) / (upperClip - lowerClip);
	return lowerSource + (upperSource - lowerSource) * blend;
}
