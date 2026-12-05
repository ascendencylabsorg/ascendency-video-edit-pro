import { describe, expect, test } from "bun:test";
import {
	buildCurveRetime,
	getSourceTimeAtClipTime,
	getTimelineDurationForSourceSpan,
	retimeHasUsableCurve,
} from "@/retime";
import type { RetimeConfig } from "@/timeline";

describe("retimeHasUsableCurve", () => {
	test("is false when the clip has no retime config", () => {
		expect(retimeHasUsableCurve({ retime: undefined })).toBe(false);
	});

	test("is false for a constant rate", () => {
		expect(retimeHasUsableCurve({ retime: { rate: 2 } })).toBe(false);
	});

	test("is true for a preset curve", () => {
		expect(
			retimeHasUsableCurve({
				retime: buildCurveRetime({ preset: "hero", sourceSpan: 10 }),
			}),
		).toBe(true);
	});

	test("is false for a curve with a single point", () => {
		const retime: RetimeConfig = {
			rate: 1,
			curve: { points: [2], sourceSpan: 10 },
		};
		expect(retimeHasUsableCurve({ retime })).toBe(false);
	});
});

describe("curve audio resampling", () => {
	test("flash-in curve maps clip time to monotonic source time", () => {
		const retime = buildCurveRetime({ preset: "flash-in", sourceSpan: 8 });
		const sourceSpan = 8;
		const clipDuration = getTimelineDurationForSourceSpan({
			sourceSpan,
			retime,
		});

		// Same per-sample mapping buildResampledBuffer uses: clipTime -> sourceTime.
		const sampleAt = (clipTime: number) =>
			getSourceTimeAtClipTime({ clipTime, retime });

		const clipTimes: number[] = [];
		for (let clipTime = 0; clipTime < clipDuration; clipTime += 0.5) {
			clipTimes.push(clipTime);
		}
		clipTimes.push(clipDuration);

		const sourceTimes = clipTimes.map((clipTime) => sampleAt(clipTime));

		for (let i = 1; i < sourceTimes.length; i++) {
			expect(sourceTimes[i]).toBeGreaterThan(sourceTimes[i - 1]);
		}

		expect(
			Math.abs(sourceTimes[sourceTimes.length - 1] - sourceSpan),
		).toBeLessThanOrEqual(1e-6);
	});
});
