import { describe, expect, test } from "bun:test";
import {
	buildCurveRetime,
	getSourceTimeAtClipTime,
	getTimelineDurationForSourceSpan,
	isUsableCurve,
	splitRetimeAtClipTime,
} from "@/retime";
import type { RetimeConfig, SpeedCurve } from "@/timeline";

const SOURCE_SPAN = 10 * 120000;
/** One media tick. */
const TICK = 1;
const SAMPLES = 24;

function buildBulletTime(): RetimeConfig {
	return buildCurveRetime({ preset: "bullet-time", sourceSpan: SOURCE_SPAN });
}

function requireCurve({ retime }: { retime: RetimeConfig }): SpeedCurve {
	const curve = retime.curve;
	if (!curve) throw new Error("expected a curve on the retime config");
	return curve;
}

function requireRetime({
	retime,
	side,
}: {
	retime: RetimeConfig | undefined;
	side: string;
}): RetimeConfig {
	if (!retime) throw new Error(`expected a ${side} retime config`);
	return retime;
}

function splitHalf({ fraction }: { fraction: number }) {
	const original = buildBulletTime();
	const duration = getTimelineDurationForSourceSpan({
		sourceSpan: SOURCE_SPAN,
		retime: original,
	});
	const splitClipTime = duration * fraction;
	const leftSourceSpan = getSourceTimeAtClipTime({
		clipTime: splitClipTime,
		retime: original,
	});
	const halves = splitRetimeAtClipTime({
		retime: original,
		leftSourceSpan,
		totalSourceSpan: SOURCE_SPAN,
	});

	return {
		original,
		duration,
		splitClipTime,
		leftSourceSpan,
		left: requireRetime({ retime: halves.left, side: "left" }),
		right: requireRetime({ retime: halves.right, side: "right" }),
	};
}

describe("retime curve window", () => {
	test("a [0, 1] window maps exactly like no window", () => {
		const whole = buildBulletTime();
		const windowed: RetimeConfig = {
			...whole,
			curve: { ...requireCurve({ retime: whole }), window: [0, 1] },
		};
		const duration = getTimelineDurationForSourceSpan({
			sourceSpan: SOURCE_SPAN,
			retime: whole,
		});

		for (let step = 0; step <= SAMPLES; step++) {
			const clipTime = (duration * step) / SAMPLES;
			expect(getSourceTimeAtClipTime({ clipTime, retime: windowed })).toBe(
				getSourceTimeAtClipTime({ clipTime, retime: whole }),
			);
		}

		expect(
			getTimelineDurationForSourceSpan({
				sourceSpan: SOURCE_SPAN,
				retime: windowed,
			}),
		).toBe(duration);
	});

	for (const fraction of [0.25, 0.5, 0.8]) {
		test(`a split at ${fraction * 100}% keeps source time continuous`, () => {
			const { original, duration, splitClipTime, leftSourceSpan, left, right } =
				splitHalf({ fraction });

			const leftWindow = requireCurve({ retime: left }).window;
			const rightWindow = requireCurve({ retime: right }).window;
			const expectedMid = leftSourceSpan / SOURCE_SPAN;
			expect(leftWindow?.[0]).toBe(0);
			expect(rightWindow?.[1]).toBe(1);
			expect(leftWindow?.[1]).toBeCloseTo(expectedMid, 12);
			expect(rightWindow?.[0]).toBeCloseTo(expectedMid, 12);

			for (let step = 0; step <= SAMPLES; step++) {
				const clipTime = (splitClipTime * step) / SAMPLES;
				const expected = getSourceTimeAtClipTime({
					clipTime,
					retime: original,
				});
				const actual = getSourceTimeAtClipTime({ clipTime, retime: left });
				expect(Math.abs(actual - expected)).toBeLessThanOrEqual(TICK);
			}

			for (let step = 1; step <= SAMPLES; step++) {
				const clipTime =
					splitClipTime + ((duration - splitClipTime) * step) / SAMPLES;
				const expected = getSourceTimeAtClipTime({
					clipTime,
					retime: original,
				});
				const actual =
					leftSourceSpan +
					getSourceTimeAtClipTime({
						clipTime: clipTime - splitClipTime,
						retime: right,
					});
				expect(Math.abs(actual - expected)).toBeLessThanOrEqual(TICK);
			}
		});

		test(`a split at ${fraction * 100}% keeps the two clip durations adding up`, () => {
			const { duration, left, right } = splitHalf({ fraction });

			const leftDuration = getTimelineDurationForSourceSpan({
				sourceSpan: requireCurve({ retime: left }).sourceSpan,
				retime: left,
			});
			const rightDuration = getTimelineDurationForSourceSpan({
				sourceSpan: requireCurve({ retime: right }).sourceSpan,
				retime: right,
			});

			expect(
				Math.abs(leftDuration + rightDuration - duration),
			).toBeLessThanOrEqual(2);
		});
	}

	test("a second split of the right half keeps windows composing", () => {
		const { leftSourceSpan, right } = splitHalf({ fraction: 0.5 });
		const rightSourceSpan = SOURCE_SPAN - leftSourceSpan;
		const rightDuration = getTimelineDurationForSourceSpan({
			sourceSpan: rightSourceSpan,
			retime: right,
		});
		const splitClipTime = rightDuration * 0.5;
		const secondLeftSourceSpan = getSourceTimeAtClipTime({
			clipTime: splitClipTime,
			retime: right,
		});

		const halves = splitRetimeAtClipTime({
			retime: right,
			leftSourceSpan: secondLeftSourceSpan,
			totalSourceSpan: rightSourceSpan,
		});
		const rightLeft = requireRetime({
			retime: halves.left,
			side: "right-left",
		});
		const rightRight = requireRetime({
			retime: halves.right,
			side: "right-right",
		});

		const rightWindow = requireCurve({ retime: right }).window;
		expect(requireCurve({ retime: rightLeft }).window?.[0]).toBe(
			rightWindow?.[0],
		);
		expect(requireCurve({ retime: rightRight }).window?.[1]).toBe(
			rightWindow?.[1],
		);

		for (let step = 0; step <= SAMPLES; step++) {
			const clipTime = (splitClipTime * step) / SAMPLES;
			const expected = getSourceTimeAtClipTime({ clipTime, retime: right });
			const actual = getSourceTimeAtClipTime({
				clipTime,
				retime: rightLeft,
			});
			expect(Math.abs(actual - expected)).toBeLessThanOrEqual(TICK);
		}

		for (let step = 1; step <= SAMPLES; step++) {
			const clipTime =
				splitClipTime + ((rightDuration - splitClipTime) * step) / SAMPLES;
			const expected = getSourceTimeAtClipTime({ clipTime, retime: right });
			const actual =
				secondLeftSourceSpan +
				getSourceTimeAtClipTime({
					clipTime: clipTime - splitClipTime,
					retime: rightRight,
				});
			expect(Math.abs(actual - expected)).toBeLessThanOrEqual(TICK);
		}
	});

	test("rejects malformed windows", () => {
		const points = [1, 2];
		const invalid: unknown[] = [
			{ points, sourceSpan: 10, window: [0.5, 0.5] },
			{ points, sourceSpan: 10, window: [-0.1, 1] },
			{ points, sourceSpan: 10, window: [0, 1.2] },
			{ points, sourceSpan: 10, window: ["a", 1] },
			{ points, sourceSpan: 10, window: [0] },
			{ points, sourceSpan: 10, window: [Number.NaN, 1] },
		];

		for (const raw of invalid) {
			// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the windows are deliberately malformed, so they are not type-correct by design.
			const curve = raw as SpeedCurve;
			expect(isUsableCurve({ curve })).toBe(false);
		}

		expect(
			isUsableCurve({ curve: { points, sourceSpan: 10, window: [0, 1] } }),
		).toBe(true);
	});
});
