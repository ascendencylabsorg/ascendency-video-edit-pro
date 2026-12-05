/**
 * The lengths an "in" or "out" animation can run for, and the helpers the
 * picker and the plans agree on.
 *
 * Pure: no editor access, no wasm. Ticks are MediaTime ticks (120_000 per
 * second) so the values here line up with the plans planMotion returns.
 */

export const TICKS_PER_SECOND = 120_000;

/** The lengths the length picker offers, in the order it shows them. */
export const MOTION_LENGTH_SECONDS = [0.3, 0.5, 1, 1.5, 2] as const;

/** Converts a length in seconds to MediaTime ticks for planMotion. */
export function motionTicksForLength({ seconds }: { seconds: number }): number {
	if (!Number.isFinite(seconds) || seconds <= 0) {
		throw new RangeError("seconds must be a finite number above 0");
	}
	return Math.round(seconds * TICKS_PER_SECOND);
}

/** The label the length buttons and hints show: "1", "0.5", "1.5". */
export function formatMotionSeconds({ seconds }: { seconds: number }): string {
	return Number.isInteger(seconds) ? String(seconds) : seconds.toFixed(1);
}

/** One line under the tiles saying how much of the clip the animation covers. */
export function motionLengthHint({
	seconds,
	phase,
}: {
	seconds: number;
	phase: "in" | "out";
}): string {
	const length = formatMotionSeconds({ seconds });
	return phase === "in"
		? `Plays over the first ${length} s of the clip.`
		: `Plays over the last ${length} s of the clip.`;
}
