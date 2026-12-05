import { describe, expect, test } from "bun:test";
import {
	SPEED_CURVE_PRESETS,
	buildCurveRetime,
	buildCurveTable,
	curveClipTimeAtSource,
	curveRateAtSource,
	curveSourceTimeAtClip,
	getClipTimeAtSourceTime,
	getEffectiveRateAt,
	getSourceTimeAtClipTime,
	getTimelineDurationForSourceSpan,
	isUsableCurve,
	type SpeedCurvePresetId,
} from "@/retime";
import type { RetimeConfig, SpeedCurve } from "@/timeline";

const PRESET_IDS = Object.keys(SPEED_CURVE_PRESETS) as SpeedCurvePresetId[];

function curveRetime({
	preset,
	span,
}: {
	preset: SpeedCurvePresetId;
	span: number;
}): RetimeConfig {
	return buildCurveRetime({ preset, sourceSpan: span });
}

describe("retime curve", () => {
	test("flat curve behaves like a constant rate", () => {
		const retime: RetimeConfig = {
			rate: 1,
			curve: { points: [2, 2], sourceSpan: 10 },
		};

		expect(getSourceTimeAtClipTime({ clipTime: 2.5, retime })).toBeCloseTo(
			5,
			6,
		);
		expect(
			getTimelineDurationForSourceSpan({ sourceSpan: 10, retime }),
		).toBeCloseTo(5, 6);
		expect(getClipTimeAtSourceTime({ sourceTime: 5, retime })).toBeCloseTo(
			2.5,
			6,
		);
	});

	test("integrates a ramp curve to the analytic duration", () => {
		const retime: RetimeConfig = {
			rate: 1,
			curve: { points: [1, 2], sourceSpan: 10 },
		};

		expect(
			getTimelineDurationForSourceSpan({ sourceSpan: 10, retime }),
		).toBeCloseTo(10 * Math.LN2, 2);
	});

	test("round trips clip time through source time for every preset", () => {
		for (const preset of PRESET_IDS) {
			const retime = curveRetime({ preset, span: 12 });
			for (const clipTime of [0, 1, 3.3, 6, 9]) {
				const sourceTime = getSourceTimeAtClipTime({ clipTime, retime });
				expect(getClipTimeAtSourceTime({ sourceTime, retime })).toBeCloseTo(
					clipTime,
					6,
				);
			}
		}
	});

	test("source time strictly increases with clip time for every preset", () => {
		for (const preset of PRESET_IDS) {
			const retime = curveRetime({ preset, span: 12 });
			const duration = getTimelineDurationForSourceSpan({
				sourceSpan: 12,
				retime,
			});
			let previous = getSourceTimeAtClipTime({ clipTime: 0, retime });
			for (let step = 1; step <= 40; step++) {
				const clipTime = (duration * step) / 40;
				const sourceTime = getSourceTimeAtClipTime({ clipTime, retime });
				expect(sourceTime).toBeGreaterThan(previous);
				previous = sourceTime;
			}
		}
	});

	test("keeps the last curve rate beyond the span", () => {
		const curve: SpeedCurve = { points: [1, 2], sourceSpan: 10 };
		const endClipTime = curveClipTimeAtSource({ curve, sourceTime: 10 });

		expect(curveClipTimeAtSource({ curve, sourceTime: 15 })).toBeCloseTo(
			endClipTime + 2.5,
			6,
		);
		expect(
			curveSourceTimeAtClip({ curve, clipTime: endClipTime + 2.5 }),
		).toBeCloseTo(15, 6);
	});

	test("falls back to the constant rate for unusable curves", () => {
		const unusable: SpeedCurve[] = [
			{ points: [2], sourceSpan: 10 },
			{ points: [2, 0], sourceSpan: 10 },
			{ points: [2, Number.NaN], sourceSpan: 10 },
			{ points: [2, 2], sourceSpan: 0 },
		];

		for (const curve of unusable) {
			const retime: RetimeConfig = { rate: 3, curve };
			expect(isUsableCurve({ curve })).toBe(false);
			expect(getSourceTimeAtClipTime({ clipTime: 2, retime })).toBe(6);
			expect(getClipTimeAtSourceTime({ sourceTime: 6, retime })).toBe(2);
			expect(getTimelineDurationForSourceSpan({ sourceSpan: 6, retime })).toBe(
				2,
			);
			expect(getEffectiveRateAt({ clipTime: 2, retime })).toBe(3);
		}
	});

	test("reports the hero curve rate at the slow point", () => {
		const curve: SpeedCurve = {
			points: [...SPEED_CURVE_PRESETS.hero],
			sourceSpan: 10,
		};
		const retime: RetimeConfig = { rate: 1, curve };
		const slowClipTime = getClipTimeAtSourceTime({ sourceTime: 5, retime });

		expect(curveRateAtSource({ curve, sourceTime: 5 })).toBeCloseTo(0.3, 3);
		expect(getEffectiveRateAt({ clipTime: slowClipTime, retime })).toBeCloseTo(
			0.3,
			3,
		);
	});

	test("builds retime configs from presets", () => {
		const retime = buildCurveRetime({ preset: "flash-in", sourceSpan: 8 });

		expect(retime.rate).toBe(1);
		expect(retime.maintainPitch).toBe(false);
		expect(retime.curve?.points).toEqual([...SPEED_CURVE_PRESETS["flash-in"]]);
		expect(retime.curve?.sourceSpan).toBe(8);
	});

	test("memoises the curve table per curve object", () => {
		const curve: SpeedCurve = { points: [1, 2], sourceSpan: 10 };

		expect(buildCurveTable({ curve })).toBe(buildCurveTable({ curve }));
		expect(buildCurveTable({ curve: { ...curve } })).not.toBe(
			buildCurveTable({ curve }),
		);
	});
});
