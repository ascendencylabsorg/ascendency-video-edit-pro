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
