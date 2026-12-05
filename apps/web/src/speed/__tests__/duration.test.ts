import { describe, expect, test } from "bun:test";
import { TICKS_PER_SECOND } from "@/wasm";
import {
	clipSeconds,
	formatDurationSeconds,
	rateForDuration,
} from "@/speed/duration";

const tenSeconds = 10 * TICKS_PER_SECOND;

describe("speed duration", () => {
	test("clip length in seconds", () => {
		expect(clipSeconds({ duration: tenSeconds })).toBe(10);
	});

	test("a target length sets the speed", () => {
		expect(rateForDuration({ sourceSpan: tenSeconds, targetSeconds: 5 })).toBe(
			2,
		);
		expect(rateForDuration({ sourceSpan: tenSeconds, targetSeconds: 20 })).toBe(
			0.5,
		);
	});

	test("clamps to 0.01x and 100x", () => {
		expect(
			rateForDuration({ sourceSpan: tenSeconds, targetSeconds: 0.05 }),
		).toBe(100);
		expect(
			rateForDuration({ sourceSpan: tenSeconds, targetSeconds: 0.01 }),
		).toBe(100);
		expect(
			rateForDuration({ sourceSpan: tenSeconds, targetSeconds: 1000 }),
		).toBe(0.01);
	});

	test("rejects unusable input", () => {
		for (const targetSeconds of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
			expect(
				rateForDuration({ sourceSpan: tenSeconds, targetSeconds }),
			).toBeNull();
		}
		expect(rateForDuration({ sourceSpan: 0, targetSeconds: 5 })).toBeNull();
	});

	test("formats to one decimal", () => {
		expect(formatDurationSeconds({ seconds: 12 })).toBe("12.0");
		expect(formatDurationSeconds({ seconds: 3.94 })).toBe("3.9");
	});
});
