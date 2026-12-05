import { describe, expect, test } from "bun:test";
import {
	buildCurveRetime,
	getClipSecondsAtSourceSeconds,
	getSourceSecondsAtClipSeconds,
	getSourceTimeAtClipTime,
	getTimelineDurationForSourceSpan,
	RETIME_TICKS_PER_SECOND,
} from "@/retime";
import { TICKS_PER_SECOND } from "@/wasm";

const SECOND = RETIME_TICKS_PER_SECOND;

describe("retime in seconds for audio", () => {
	test("uses the timeline's ticks per second", () => {
		expect(RETIME_TICKS_PER_SECOND).toBe(TICKS_PER_SECOND);
	});

	test("a constant rate gives the same answer in seconds and ticks", () => {
		const retime = { rate: 2 };
		expect(getSourceSecondsAtClipSeconds({ clipSeconds: 3, retime })).toBe(6);
		expect(getClipSecondsAtSourceSeconds({ sourceSeconds: 6, retime })).toBe(3);
	});

	test("a curve built in ticks maps the same in seconds", () => {
		// A 10 s source with a curve, as the Speed tab builds it (span in ticks).
		const retime = buildCurveRetime({
			preset: "hero",
			sourceSpan: 10 * SECOND,
		});
		const clipTicks = getTimelineDurationForSourceSpan({
			sourceSpan: 10 * SECOND,
			retime,
		});
		for (const fraction of [0, 0.1, 0.37, 0.5, 0.8, 1]) {
			const ticks = getSourceTimeAtClipTime({
				clipTime: clipTicks * fraction,
				retime,
			});
			const seconds = getSourceSecondsAtClipSeconds({
				clipSeconds: (clipTicks * fraction) / SECOND,
				retime,
			});
			expect(seconds).toBeCloseTo(ticks / SECOND, 6);
		}
		// The whole clip in seconds reaches the end of the source.
		expect(
			getSourceSecondsAtClipSeconds({
				clipSeconds: clipTicks / SECOND,
				retime,
			}),
		).toBeCloseTo(10, 6);
	});

	test("the hero curve slows down in the middle when read in seconds", () => {
		const retime = buildCurveRetime({
			preset: "hero",
			sourceSpan: 10 * SECOND,
		});
		const clipSeconds =
			getTimelineDurationForSourceSpan({ sourceSpan: 10 * SECOND, retime }) /
			SECOND;
		const step = clipSeconds / 100;
		const sourceStepAt = (at: number) =>
			getSourceSecondsAtClipSeconds({ clipSeconds: at + step, retime }) -
			getSourceSecondsAtClipSeconds({ clipSeconds: at, retime });
		// Start runs near 1.5x, the middle near 0.3x.
		expect(sourceStepAt(0) / step).toBeGreaterThan(1.3);
		const middle = getClipSecondsAtSourceSeconds({ sourceSeconds: 5, retime });
		expect(sourceStepAt(middle) / step).toBeLessThan(0.4);
	});

	test("seconds round-trip through a curve", () => {
		const retime = buildCurveRetime({
			preset: "flash-in",
			sourceSpan: 8 * SECOND,
		});
		for (const clipSeconds of [0, 0.25, 1, 2.5, 4]) {
			const source = getSourceSecondsAtClipSeconds({ clipSeconds, retime });
			expect(
				getClipSecondsAtSourceSeconds({ sourceSeconds: source, retime }),
			).toBeCloseTo(clipSeconds, 6);
		}
	});
});
