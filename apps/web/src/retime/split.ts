import type { RetimeConfig } from "@/timeline";
import { retimeHasUsableCurve } from "./curve";
import { getSourceTimeAtClipTime } from "./resolve";

export function getSourceSpanAtClipTime({
	clipTime,
	retime,
}: {
	clipTime: number;
	retime?: RetimeConfig;
}): number {
	return Math.max(0, getSourceTimeAtClipTime({ clipTime, retime }));
}

/**
 * Splits a retime config at a source-side boundary. A constant rate is the same
 * on both halves, but a speed curve is not: each half keeps only its own slice
 * of the curve, expressed as a `window` into the original points. Without that
 * the right half would restart the curve and the left half would stretch the
 * whole curve into its shorter source span.
 */
export function splitRetimeAtClipTime({
	retime,
	leftSourceSpan,
	totalSourceSpan,
}: {
	retime?: RetimeConfig;
	leftSourceSpan: number;
	totalSourceSpan: number;
}): {
	left: RetimeConfig | undefined;
	right: RetimeConfig | undefined;
} {
	const unchanged = { left: retime, right: retime };

	if (!retimeHasUsableCurve({ retime })) {
		return unchanged;
	}
	if (
		totalSourceSpan <= 0 ||
		leftSourceSpan <= 0 ||
		leftSourceSpan >= totalSourceSpan
	) {
		return unchanged;
	}

	const curve = retime?.curve;
	if (!curve) {
		return unchanged;
	}

	const [w0, w1] = curve.window ?? [0, 1];
	const fraction = leftSourceSpan / totalSourceSpan;
	const midWindow = w0 + fraction * (w1 - w0);
	const points = [...curve.points];

	return {
		left: {
			...retime,
			curve: { points, sourceSpan: leftSourceSpan, window: [w0, midWindow] },
		},
		right: {
			...retime,
			curve: {
				points: [...curve.points],
				sourceSpan: totalSourceSpan - leftSourceSpan,
				window: [midWindow, w1],
			},
		},
	};
}

export function adjustRetimeForTrimChange({
	retime,
}: {
	retime?: RetimeConfig;
	clipTrimTime: number;
	side: "start" | "end";
}): RetimeConfig | undefined {
	return retime;
}
