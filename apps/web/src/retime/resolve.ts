import type { RetimeConfig } from "@/timeline";
import {
	curveClipTimeAtSource,
	curveRateAtSource,
	curveSourceTimeAtClip,
	isUsableCurve,
} from "@/retime/curve";
import { clampRetimeRate } from "@/retime/rate";

function getSafeRate({ rate }: { rate: number }): number {
	return clampRetimeRate({ rate });
}

export function getSourceTimeAtClipTime({
	clipTime,
	retime,
}: {
	clipTime: number;
	retime?: RetimeConfig;
}): number {
	const curve = retime?.curve;
	if (!curve || !isUsableCurve({ curve })) {
		return clipTime * getSafeRate({ rate: retime?.rate ?? 1 });
	}

	return curveSourceTimeAtClip({ curve, clipTime });
}

export function getClipTimeAtSourceTime({
	sourceTime,
	retime,
}: {
	sourceTime: number;
	retime?: RetimeConfig;
}): number {
	const curve = retime?.curve;
	if (!curve || !isUsableCurve({ curve })) {
		return sourceTime / getSafeRate({ rate: retime?.rate ?? 1 });
	}

	return curveClipTimeAtSource({ curve, sourceTime });
}

export function getEffectiveRateAt({
	clipTime,
	retime,
}: {
	clipTime?: number;
	retime?: RetimeConfig;
}): number {
	const curve = retime?.curve;
	if (!curve || !isUsableCurve({ curve })) {
		return getSafeRate({ rate: retime?.rate ?? 1 });
	}

	const sourceTime = getSourceTimeAtClipTime({
		clipTime: clipTime ?? 0,
		retime,
	});
	return curveRateAtSource({ curve, sourceTime });
}

export function getTimelineDurationForSourceSpan({
	sourceSpan,
	retime,
}: {
	sourceSpan: number;
	retime?: RetimeConfig;
}): number {
	if (sourceSpan <= 0) {
		return 0;
	}

	const curve = retime?.curve;
	if (!curve || !isUsableCurve({ curve })) {
		return sourceSpan / getSafeRate({ rate: retime?.rate ?? 1 });
	}

	return curveClipTimeAtSource({ curve, sourceTime: sourceSpan });
}

/**
 * Retime curves store their source span in media ticks, the timeline's unit.
 * Audio code works in seconds, so it must map through these wrappers: a constant
 * rate is unit-free, but a curve is not.
 */
export const RETIME_TICKS_PER_SECOND = 120_000;

export function getSourceSecondsAtClipSeconds({
	clipSeconds,
	retime,
}: {
	clipSeconds: number;
	retime?: RetimeConfig;
}): number {
	return (
		getSourceTimeAtClipTime({
			clipTime: clipSeconds * RETIME_TICKS_PER_SECOND,
			retime,
		}) / RETIME_TICKS_PER_SECOND
	);
}

export function getClipSecondsAtSourceSeconds({
	sourceSeconds,
	retime,
}: {
	sourceSeconds: number;
	retime?: RetimeConfig;
}): number {
	return (
		getClipTimeAtSourceTime({
			sourceTime: sourceSeconds * RETIME_TICKS_PER_SECOND,
			retime,
		}) / RETIME_TICKS_PER_SECOND
	);
}
