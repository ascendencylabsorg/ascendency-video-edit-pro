import { describe, expect, test } from "bun:test";
import {
	MAX_RETIME_RATE,
	SPEED_CURVE_PRESETS,
	curveRateAtSource,
	getClipTimeAtSourceTime,
	getSourceTimeAtClipTime,
	getTimelineDurationForSourceSpan,
	isUsableCurve,
	type SpeedCurvePresetId,
} from "@/retime";
import type { RetimeConfig, SpeedCurve } from "@/timeline";

/** Preset order is the order the Speed tab lists them in. */
const PRESET_ORDER: SpeedCurvePresetId[] = [
	"ramp-up",
	"ramp-down",
	"montage",
	"hero",
	"bullet-time",
	"jump-cut",
	"flash-in",
	"flash-out",
];

const ROUND_TRIP_PRESETS: SpeedCurvePresetId[] = ["montage", "jump-cut"];
const ROUND_TRIP_FRACTIONS = [0.25, 0.5, 0.75];
const MAX_ROUND_TRIP_ERROR_TICKS = 2;

/** A 10 s source in media ticks. */
const SOURCE_SPAN = 10 * 120_000;

function curveFor({ preset }: { preset: SpeedCurvePresetId }): SpeedCurve {
	return { points: [...SPEED_CURVE_PRESETS[preset]], sourceSpan: SOURCE_SPAN };
}

function retimeOf({ preset }: { preset: SpeedCurvePresetId }): RetimeConfig {
	return { rate: 1, curve: curveFor({ preset }) };
}

describe("speed curve presets", () => {
	test("lists every preset in the promised order", () => {
		expect(Object.keys(SPEED_CURVE_PRESETS)).toEqual([...PRESET_ORDER]);
	});

	test("every preset is a usable curve", () => {
		for (const preset of PRESET_ORDER) {
			expect(isUsableCurve({ curve: curveFor({ preset }) })).toBe(true);
		}
	});

	test("montage beats faster than real time and shortens the clip", () => {
		const curve = curveFor({ preset: "montage" });
		const duration = getTimelineDurationForSourceSpan({
			sourceSpan: SOURCE_SPAN,
			retime: retimeOf({ preset: "montage" }),
		});

		expect(duration).toBeLessThan(SOURCE_SPAN);
		expect(
			curveRateAtSource({ curve, sourceTime: SOURCE_SPAN / 6 }),
		).toBeGreaterThan(2);
	});

	test("jump cut holds full speed and gets clamped at its 6x beat", () => {
		const curve = curveFor({ preset: "jump-cut" });

		expect(curveRateAtSource({ curve, sourceTime: 0 })).toBe(1);
		expect(SPEED_CURVE_PRESETS["jump-cut"][2]).toBe(6);
		expect(
			curveRateAtSource({ curve, sourceTime: (2 / 9) * SOURCE_SPAN }),
		).toBe(MAX_RETIME_RATE);
	});

	test("round trips montage and jump cut clip time within two ticks", () => {
		for (const preset of ROUND_TRIP_PRESETS) {
			const retime = retimeOf({ preset });
			const duration = getTimelineDurationForSourceSpan({
				sourceSpan: SOURCE_SPAN,
				retime,
			});

			for (const fraction of ROUND_TRIP_FRACTIONS) {
				const clipTime = duration * fraction;
				const sourceTime = getSourceTimeAtClipTime({ clipTime, retime });
				const roundTrip = getClipTimeAtSourceTime({ sourceTime, retime });

				expect(Math.abs(roundTrip - clipTime)).toBeLessThanOrEqual(
					MAX_ROUND_TRIP_ERROR_TICKS,
				);
			}
		}
	});
});
