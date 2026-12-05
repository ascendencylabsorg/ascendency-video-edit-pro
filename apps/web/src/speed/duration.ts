import { TICKS_PER_SECOND } from "@/wasm";
import { clampRetimeRate } from "@/retime/rate";

export function clipSeconds({ duration }: { duration: number }): number {
	return duration / TICKS_PER_SECOND;
}

export function rateForDuration({
	sourceSpan,
	targetSeconds,
}: {
	sourceSpan: number;
	targetSeconds: number;
}): number | null {
	if (!Number.isFinite(targetSeconds) || targetSeconds <= 0) return null;
	if (!Number.isFinite(sourceSpan) || sourceSpan <= 0) return null;
	return clampRetimeRate({
		rate: sourceSpan / (targetSeconds * TICKS_PER_SECOND),
	});
}

export function formatDurationSeconds({
	seconds,
}: {
	seconds: number;
}): string {
	return seconds.toFixed(1);
}
