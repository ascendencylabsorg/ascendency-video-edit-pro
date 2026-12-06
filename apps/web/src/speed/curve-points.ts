import type { RetimeConfig } from "@/timeline";
import { clamp } from "@/utils/math";

export const CURVE_POINT_MIN = 0.1;
export const CURVE_POINT_MAX = 10;
export const CURVE_MIN_POINTS = 2;
export const CURVE_MAX_POINTS = 10;

function toCurvePoint({ value }: { value: number }): number {
	const clamped = clamp({ value, min: CURVE_POINT_MIN, max: CURVE_POINT_MAX });
	return Math.round(clamped * 100) / 100;
}

function isInRange({
	points,
	index,
}: {
	points: number[];
	index: number;
}): boolean {
	return Number.isInteger(index) && index >= 0 && index < points.length;
}

/** Sets one curve point, clamped to 0.1-10x and rounded to 2 decimals. */
export function setCurvePoint({
	retime,
	index,
	value,
}: {
	retime?: RetimeConfig;
	index: number;
	value: number;
}): RetimeConfig | undefined {
	const curve = retime?.curve;
	if (!retime || !curve) return retime;
	if (!Number.isFinite(value)) return retime;
	if (!isInRange({ points: curve.points, index })) return retime;

	const points = [...curve.points];
	points[index] = toCurvePoint({ value });

	return { ...retime, curve: { ...curve, points } };
}

/** Appends a copy of the last point while the curve has room for another. */
export function addCurvePoint({
	retime,
}: {
	retime?: RetimeConfig;
}): RetimeConfig | undefined {
	const curve = retime?.curve;
	if (!retime || !curve) return retime;
	if (curve.points.length >= CURVE_MAX_POINTS) return retime;

	const lastPoint = curve.points[curve.points.length - 1];
	if (lastPoint === undefined) return retime;

	return {
		...retime,
		curve: { ...curve, points: [...curve.points, lastPoint] },
	};
}

/** Removes one curve point while the curve keeps its minimum of two. */
export function removeCurvePoint({
	retime,
	index,
}: {
	retime?: RetimeConfig;
	index: number;
}): RetimeConfig | undefined {
	const curve = retime?.curve;
	if (!retime || !curve) return retime;
	if (curve.points.length <= CURVE_MIN_POINTS) return retime;
	if (!isInRange({ points: curve.points, index })) return retime;

	const points = [
		...curve.points.slice(0, index),
		...curve.points.slice(index + 1),
	];

	return { ...retime, curve: { ...curve, points } };
}
