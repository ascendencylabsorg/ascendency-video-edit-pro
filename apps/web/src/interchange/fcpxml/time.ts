/* eslint-disable opencut/prefer-object-params -- positional time maths mirrors the FCPXML time fields. */

/** MediaTime ticks per second (`TICKS_PER_SEC` in the Rust time crate). */
export const TICKS_PER_SECOND = 120_000;

/** Structural stand-in for `FrameRate`, so this module needs no wasm. */
export interface FcpxmlFrameRate {
	numerator: number;
	denominator: number;
}

/** Seconds per frame as a fraction: 30 fps -> 1/30, 29.97 fps -> 1001/30000. */
export function frameDurationOf(fps: FcpxmlFrameRate): {
	num: number;
	den: number;
} {
	return { num: fps.denominator, den: fps.numerator };
}

/** Ticks -> whole frames, rounded to the nearest frame. */
export function ticksToFrames(ticks: number, fps: FcpxmlFrameRate): number {
	return Math.round(
		(ticks * fps.numerator) / (fps.denominator * TICKS_PER_SECOND),
	);
}

function gcd(a: number, b: number): number {
	return b === 0 ? a : gcd(b, a % b);
}

/**
 * Whole frames -> a rational seconds string. Final Cut only keeps clip lengths
 * that are exact multiples of the frame duration, so this never writes a
 * decimal: 45 frames at 30 fps is "3/2s".
 */
export function framesToTime(frames: number, fps: FcpxmlFrameRate): string {
	if (frames < 0) {
		throw new RangeError(`frames must not be negative, got ${frames}`);
	}
	if (frames === 0) return "0s";

	const numerator = frames * fps.denominator;
	const denominator = fps.numerator;
	const divisor = gcd(Math.abs(numerator), Math.abs(denominator));
	const n = numerator / divisor;
	const d = denominator / divisor;

	return d === 1 ? `${n}s` : `${n}/${d}s`;
}

/** Ticks -> a rational seconds string, snapped to the sequence frame grid. */
export function ticksToTime(ticks: number, fps: FcpxmlFrameRate): string {
	return framesToTime(ticksToFrames(ticks, fps), fps);
}
