import { describe, expect, test } from "bun:test";
import { planRemoveSilencesForElement } from "../remove-silences-plan";

const s = 120_000;
const sampleRate = 48_000;
const fps30 = { numerator: 30, denominator: 1 };

/**
 * 1 kHz sine at 0.5 amplitude for "speech", exact zeros for silence, built over
 * the given [start, end] seconds so the boundaries are sample-accurate.
 */
const buildSamples = ({
	seconds,
	speech,
}: {
	seconds: number;
	speech: { start: number; end: number }[];
}): Float32Array => {
	const samples = new Float32Array(seconds * sampleRate);
	for (let i = 0; i < samples.length; i++) {
		const time = i / sampleRate;
		const talking = speech.some(
			(range) => time >= range.start && time < range.end,
		);
		samples[i] = talking ? 0.5 * Math.sin(2 * Math.PI * 1000 * time) : 0;
	}
	return samples;
};

const clip = (overrides: Record<string, unknown> = {}) => ({
	startTime: 10 * s,
	duration: 6 * s,
	trimStart: 0,
	...overrides,
});

describe("planRemoveSilencesForElement", () => {
	test("cuts the mid-clip pause and leaves two kept segments", () => {
		const samples = buildSamples({
			seconds: 6,
			speech: [
				{ start: 0, end: 2 },
				{ start: 3.5, end: 6 },
			],
		});

		const { keep, removedTicks } = planRemoveSilencesForElement({
			samples,
			sampleRate,
			element: clip(),
			fps: fps30,
		});

		expect(keep).toHaveLength(2);
		expect(keep[0].start).toBe(10 * s);
		expect(Math.abs(keep[0].end - 12 * s)).toBeLessThan(0.1 * s);
		expect(Math.abs(keep[1].start - 13.5 * s)).toBeLessThan(0.1 * s);
		expect(keep[1].end).toBe(16 * s);
		expect(removedTicks).toBeGreaterThanOrEqual(1.2 * s);
		expect(removedTicks).toBeLessThanOrEqual(1.5 * s);
	});

	test("leaves a pause shorter than half a second alone", () => {
		const samples = buildSamples({
			seconds: 6,
			speech: [
				{ start: 0, end: 2 },
				{ start: 2.3, end: 6 },
			],
		});

		const { removedTicks } = planRemoveSilencesForElement({
			samples,
			sampleRate,
			element: clip(),
			fps: fps30,
		});

		expect(removedTicks).toBe(0);
	});

	test("halves the gap positions at rate 2", () => {
		const samples = buildSamples({
			seconds: 6,
			speech: [
				{ start: 0, end: 2 },
				{ start: 3.5, end: 6 },
			],
		});

		const { keep } = planRemoveSilencesForElement({
			samples,
			sampleRate,
			element: clip({ retime: { rate: 2 } }),
			fps: fps30,
		});

		expect(keep).toHaveLength(2);
		expect(Math.abs(keep[0].end - 11 * s)).toBeLessThan(0.1 * s);
		expect(Math.abs(keep[1].start - 11.75 * s)).toBeLessThan(0.1 * s);
	});

	test("keeps nothing when the whole clip is silent", () => {
		const samples = buildSamples({ seconds: 6, speech: [] });

		const { keep, removedTicks } = planRemoveSilencesForElement({
			samples,
			sampleRate,
			element: clip(),
			fps: fps30,
		});

		expect(keep).toEqual([]);
		expect(removedTicks).toBe(6 * s);
	});
});
