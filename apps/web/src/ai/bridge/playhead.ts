/**
 * Where the playhead sits, for the agent bridge's read-only get_playhead tool.
 *
 * Pure: ticks in, seconds out (120_000 ticks per second), rounded to the
 * millisecond so the agent never sees float noise.
 */
const TICKS_PER_SECOND = 120_000;

function toSeconds({ ticks }: { ticks: number }): number {
	return Math.round((ticks / TICKS_PER_SECOND) * 1000) / 1000;
}

export function playheadForAgent({
	currentTicks,
	totalTicks,
}: {
	currentTicks: number;
	totalTicks: number;
}): { seconds: number; durationSeconds: number } {
	return {
		seconds: toSeconds({ ticks: currentTicks }),
		durationSeconds: toSeconds({ ticks: totalTicks }),
	};
}
