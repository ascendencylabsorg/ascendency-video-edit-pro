import { describe, expect, test } from "bun:test";
import {
	NOISE_FLOOR_MIN_DB,
	NOISE_FLOOR_WINDOW_SECONDS,
	estimateNoiseFloorDb,
} from "..";

const SAMPLE_RATE = 48000;

/** Seeded LCG white noise, uniform in [-amplitude, amplitude]. */
const whiteNoise = ({
	seconds,
	amplitude,
	seed = 1,
}: {
	seconds: number;
	amplitude: number;
	seed?: number;
}): Float32Array => {
	const samples = new Float32Array(Math.round(seconds * SAMPLE_RATE));
	let state = seed >>> 0;
	for (let i = 0; i < samples.length; i++) {
		state = (Math.imul(1664525, state) + 1013904223) >>> 0;
		const value = (state / 4294967296) * 2 - 1;
		samples[i] = value * amplitude;
	}
	return samples;
};

describe("constants", () => {
	test("uses a 20 ms window and a -100 dB floor", () => {
		expect(NOISE_FLOOR_WINDOW_SECONDS).toBe(0.02);
		expect(NOISE_FLOOR_MIN_DB).toBe(-100);
	});
});

describe("estimateNoiseFloorDb", () => {
	test("reports white noise at its RMS level", () => {
		const samples = whiteNoise({ seconds: 2, amplitude: 0.01 });
		// Uniform noise on [-a, a] has RMS a / sqrt(3).
		const expected = 20 * Math.log10(0.01 / Math.sqrt(3));
		const floor = estimateNoiseFloorDb({ samples, sampleRate: SAMPLE_RATE });
		expect(Math.abs(floor - expected)).toBeLessThanOrEqual(2);
	});

	test("ignores the louder part of the signal", () => {
		// 1.5 s of quiet hiss, then 0.5 s of loud noise: the quiet windows are
		// still 75% of the buffer, so the 10th percentile stays down with them.
		const quiet = whiteNoise({ seconds: 1.5, amplitude: 0.01 });
		const loud = whiteNoise({ seconds: 0.5, amplitude: 0.5, seed: 7 });
		const samples = new Float32Array(quiet.length + loud.length);
		samples.set(quiet);
		samples.set(loud, quiet.length);

		const expected = 20 * Math.log10(0.01 / Math.sqrt(3));
		const floor = estimateNoiseFloorDb({ samples, sampleRate: SAMPLE_RATE });
		expect(Math.abs(floor - expected)).toBeLessThanOrEqual(2);
	});

	test("reports digital silence as the -100 dB floor", () => {
		const samples = new Float32Array(2 * SAMPLE_RATE);
		expect(estimateNoiseFloorDb({ samples, sampleRate: SAMPLE_RATE })).toBe(
			NOISE_FLOOR_MIN_DB,
		);
	});

	test("reports empty input as the -100 dB floor", () => {
		expect(
			estimateNoiseFloorDb({
				samples: new Float32Array(0),
				sampleRate: SAMPLE_RATE,
			}),
		).toBe(NOISE_FLOOR_MIN_DB);
	});

	test("honours a custom window length", () => {
		const samples = whiteNoise({ seconds: 1, amplitude: 0.01 });
		const expected = 20 * Math.log10(0.01 / Math.sqrt(3));
		const floor = estimateNoiseFloorDb({
			samples,
			sampleRate: SAMPLE_RATE,
			windowSeconds: 0.1,
		});
		expect(Math.abs(floor - expected)).toBeLessThanOrEqual(2);
	});

	test("does not mutate the input", () => {
		const samples = whiteNoise({ seconds: 0.5, amplitude: 0.01 });
		const before = Float32Array.from(samples);
		estimateNoiseFloorDb({ samples, sampleRate: SAMPLE_RATE });
		expect(samples).toEqual(before);
	});

	test("throws on a non-positive sample rate", () => {
		const samples = new Float32Array(100);
		expect(() => estimateNoiseFloorDb({ samples, sampleRate: 0 })).toThrow(
			RangeError,
		);
		expect(() => estimateNoiseFloorDb({ samples, sampleRate: -48000 })).toThrow(
			RangeError,
		);
	});

	test("throws on a non-positive window length", () => {
		const samples = new Float32Array(100);
		expect(() =>
			estimateNoiseFloorDb({
				samples,
				sampleRate: SAMPLE_RATE,
				windowSeconds: 0,
			}),
		).toThrow(RangeError);
		expect(() =>
			estimateNoiseFloorDb({
				samples,
				sampleRate: SAMPLE_RATE,
				windowSeconds: -0.02,
			}),
		).toThrow(RangeError);
	});
});
