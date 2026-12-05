import { describe, expect, test } from "bun:test";
import { MIN_BEAT_SEGMENT_TICKS } from "../../timeline/bookmarks/beat-cuts";
import { beatPlanForElement, describeTempo } from "../beat-actions";

const PER_SECOND = 120_000;
const s = (seconds: number): number => seconds * PER_SECOND;

const fps30 = { numerator: 30, denominator: 1 };

// 120 BPM: a beat every 0.5 s across 10 s of source.
const beats = Array.from({ length: 20 }, (_, index) => index * 0.5);

const clip = (overrides: Record<string, unknown> = {}) => ({
	startTime: 0,
	duration: s(10),
	trimStart: 0,
	...overrides,
});

describe("beatPlanForElement", () => {
	test("marks every beat on 0.5 s steps at 30 fps", () => {
		const { markTimes } = beatPlanForElement({
			beats,
			element: clip(),
			every: 1,
			fps: fps30,
		});

		expect(markTimes).toHaveLength(20);
		expect(markTimes[0]).toBe(0);
		expect(markTimes[1]).toBe(s(0.5));
		expect(markTimes[markTimes.length - 1]).toBe(s(9.5));
		for (const time of markTimes) {
			// 30 fps means whole multiples of 1/30 s.
			expect((time * 30) % PER_SECOND).toBe(0);
		}
	});

	test("keeps every fourth beat when marking bars", () => {
		const { markTimes } = beatPlanForElement({
			beats,
			element: clip(),
			every: 4,
			fps: fps30,
		});

		expect(markTimes).toEqual([
			0,
			s(2),
			s(4),
			s(6),
			s(8),
		]);
	});

	test("shifts marks earlier by the trim and drops beats before the clip", () => {
		const { markTimes } = beatPlanForElement({
			beats,
			element: clip({ startTime: s(10), trimStart: s(2) }),
			every: 1,
			fps: fps30,
		});

		// Source beats 0, 0.5, 1, 1.5 fall before the trim, so 16 remain.
		expect(markTimes).toHaveLength(16);
		expect(markTimes[0]).toBe(s(10));
		expect(markTimes[1]).toBe(s(10.5));
		expect(markTimes[markTimes.length - 1]).toBe(s(17.5));
	});

	test("never cuts on the clip edges or closer than the minimum segment", () => {
		const { markTimes, cutTimes } = beatPlanForElement({
			beats,
			element: clip(),
			every: 1,
			fps: fps30,
		});

		expect(markTimes.length).toBeGreaterThan(0);
		expect(cutTimes).not.toContain(0);
		expect(cutTimes).not.toContain(s(10));

		let last = 0;
		for (const time of cutTimes) {
			expect(time).toBeGreaterThan(0);
			expect(time).toBeLessThan(s(10));
			expect(time - last).toBeGreaterThanOrEqual(MIN_BEAT_SEGMENT_TICKS);
			last = time;
		}
		expect(s(10) - last).toBeGreaterThanOrEqual(MIN_BEAT_SEGMENT_TICKS);
	});
});

describe("describeTempo", () => {
	test("reports no beat when the detector found none", () => {
		expect(describeTempo({ bpm: 0, confidence: 0 })).toBe(
			"No steady beat found",
		);
	});

	test("rounds the tempo to a whole BPM", () => {
		expect(describeTempo({ bpm: 119.6, confidence: 0.9 })).toBe("120 BPM");
	});

	test("flags a low confidence tempo", () => {
		expect(describeTempo({ bpm: 120, confidence: 0.2 })).toBe(
			"120 BPM (low confidence)",
		);
	});
});
