/* eslint-disable opencut/prefer-object-params -- positional time maths mirrors the OTIO schema fields. */
import type { OtioRationalTime, OtioTimeRange } from "./types";

/** MediaTime ticks per second (`TICKS_PER_SEC` in the Rust time crate). */
export const TICKS_PER_SECOND = 120_000;

/** Structural stand-in for `FrameRate`, so this module needs no wasm. */
export interface OtioFrameRate {
	numerator: number;
	denominator: number;
}

/** Frames per second as a plain number, e.g. 30000/1001 -> 29.97002997. */
export function otioRate(fps: OtioFrameRate): number {
	return fps.numerator / fps.denominator;
}

/**
 * Ticks -> RationalTime at `rate`. The value may be fractional; OTIO stores a
 * double, so rounding here would only lose precision we can still recover.
 */
export function toRational(ticks: number, rate: number): OtioRationalTime {
	return {
		OTIO_SCHEMA: "RationalTime.1",
		value: (ticks * rate) / TICKS_PER_SECOND,
		rate,
	};
}

export function toRange(
	startTicks: number,
	durationTicks: number,
	rate: number,
): OtioTimeRange {
	return {
		OTIO_SCHEMA: "TimeRange.1",
		start_time: toRational(startTicks, rate),
		duration: toRational(durationTicks, rate),
	};
}

/** RationalTime -> integer ticks. Rounds because ticks are integers. */
export function fromRational(t: OtioRationalTime): number {
	return Math.round((t.value / t.rate) * TICKS_PER_SECOND);
}
