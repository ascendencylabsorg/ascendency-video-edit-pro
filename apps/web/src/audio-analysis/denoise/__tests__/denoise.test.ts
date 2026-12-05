import { describe, expect, test } from "bun:test";
import {
	DENOISE_DEFAULTS,
	DENOISE_FRAME,
	DENOISE_HOP,
	hannWindow,
	spectralDenoise,
	windowSum,
} from "..";
import {
	SAMPLE_RATE,
	bandPower,
	gaussianNoise,
	rms,
	secondsToSamples,
	seededRandom,
	tone,
	toneAmplitude,
} from "./signals";

const TONE_HZ = 1000;
const TONE_AMPLITUDE = 0.3;
const NOISE_SIGMA = 0.02;
const EXCLUDE_HZ = 200;

const zeroProfile = (): Float64Array => new Float64Array(DENOISE_FRAME / 2 + 1);

const randomBuffer = ({
	length,
	seed,
}: {
	length: number;
	seed: number;
}): Float32Array => {
	const random = seededRandom({ seed });
	const samples = new Float32Array(length);
	for (let i = 0; i < length; i++) samples[i] = random() * 2 - 1;
	return samples;
};

/** 1 s of noise, then 2 s of a 1 kHz tone buried in the same noise bed. */
const buildNoisySpeech = (): Float32Array => {
	const samples = gaussianNoise({ seconds: 3, sigma: NOISE_SIGMA, seed: 31 });
	const toneStart = secondsToSamples({ seconds: 1 });
	for (let i = toneStart; i < samples.length; i++) {
		samples[i] =
			(samples[i] as number) +
			TONE_AMPLITUDE *
				Math.sin((2 * Math.PI * TONE_HZ * (i - toneStart)) / SAMPLE_RATE);
	}
	return samples;
};

describe("windows", () => {
	test("the sqrt-Hann windows overlap-add to a constant", () => {
		expect(windowSum({ size: DENOISE_FRAME, hop: DENOISE_HOP })).toBeCloseTo(
			2,
			12,
		);
	});

	test("hannWindow is the periodic window", () => {
		const size = 8;
		const hann = hannWindow({ size });
		expect(hann[0]).toBe(0);
		expect(hann[2]).toBeCloseTo(0.5, 12);
		expect(hann[4]).toBeCloseTo(1, 12);
		expect(hann[6]).toBeCloseTo(0.5, 12);
	});
});

describe("spectralDenoise", () => {
	test("a zero profile at 0 dB reduction returns the input", () => {
		const input = gaussianNoise({ seconds: 0.5, sigma: 0.2, seed: 5 });
		const output = spectralDenoise({
			samples: input,
			sampleRate: SAMPLE_RATE,
			profile: zeroProfile(),
			options: { reductionDb: 0 },
		});

		expect(output.length).toBe(input.length);
		let maxDifference = 0;
		for (let i = 0; i < input.length; i++) {
			maxDifference = Math.max(
				maxDifference,
				Math.abs((output[i] as number) - (input[i] as number)),
			);
		}
		expect(maxDifference).toBeLessThan(1e-4);
	});

	test("removes hiss under a tone without denting the tone", () => {
		const input = buildNoisySpeech();
		// Shipped defaults only: this is the reduction the feature actually
		// delivers, with no hand-tuned oversubtraction to prop the target up.
		const output = spectralDenoise({
			samples: input,
			sampleRate: SAMPLE_RATE,
		});

		const start = secondsToSamples({ seconds: 1.1 });
		const end = secondsToSamples({ seconds: 2.9 });

		const before = bandPower({
			samples: input,
			start,
			end,
			toneHz: TONE_HZ,
			excludeHz: EXCLUDE_HZ,
		});
		const after = bandPower({
			samples: output,
			start,
			end,
			toneHz: TONE_HZ,
			excludeHz: EXCLUDE_HZ,
		});
		const dropDb = 10 * Math.log10(after / before);
		expect(dropDb).toBeLessThanOrEqual(-8);

		const amplitude = toneAmplitude({
			samples: output,
			start,
			end,
			frequency: TONE_HZ,
		});
		const amplitudeErrorDb = 20 * Math.log10(amplitude / TONE_AMPLITUDE);
		expect(Math.abs(amplitudeErrorDb)).toBeLessThanOrEqual(1);
	});

	test("keeps the length for tiny, short and long inputs", () => {
		for (const length of [1, 1000, 100_000]) {
			const input = randomBuffer({ length, seed: length + 7 });
			const output = spectralDenoise({
				samples: input,
				sampleRate: SAMPLE_RATE,
			});
			expect(output.length).toBe(length);
		}
	});

	test("never mutates the input", () => {
		const input = buildNoisySpeech();
		const before = Float32Array.from(input);
		spectralDenoise({ samples: input, sampleRate: SAMPLE_RATE });
		expect(input).toEqual(before);
	});

	test("returns an empty buffer for empty input", () => {
		const output = spectralDenoise({
			samples: new Float32Array(0),
			sampleRate: SAMPLE_RATE,
		});
		expect(output.length).toBe(0);
	});

	test("leaves silent input silent", () => {
		const output = spectralDenoise({
			samples: new Float32Array(4000),
			sampleRate: SAMPLE_RATE,
		});
		expect(rms({ samples: output, start: 0, end: output.length })).toBe(0);
	});

	test("validates the options", () => {
		const samples = randomBuffer({ length: 4000, seed: 9 });

		for (const sampleRate of [0, -1, Number.NaN]) {
			expect(() => spectralDenoise({ samples, sampleRate })).toThrow(
				RangeError,
			);
		}
		for (const reductionDb of [0.5, -61, Number.NaN]) {
			expect(() =>
				spectralDenoise({
					samples,
					sampleRate: SAMPLE_RATE,
					options: { reductionDb },
				}),
			).toThrow(RangeError);
		}
		for (const oversubtraction of [0.5, 4.5, Number.NaN]) {
			expect(() =>
				spectralDenoise({
					samples,
					sampleRate: SAMPLE_RATE,
					options: { oversubtraction },
				}),
			).toThrow(RangeError);
		}
		for (const smoothing of [-0.01, 1, Number.NaN]) {
			expect(() =>
				spectralDenoise({
					samples,
					sampleRate: SAMPLE_RATE,
					options: { smoothing },
				}),
			).toThrow(RangeError);
		}
		expect(() =>
			spectralDenoise({
				samples,
				sampleRate: SAMPLE_RATE,
				profile: new Float64Array(DENOISE_FRAME / 2),
			}),
		).toThrow(RangeError);
	});

	test("accepts the documented defaults and bounds", () => {
		const samples = randomBuffer({ length: 4000, seed: 10 });
		expect(DENOISE_DEFAULTS).toEqual({
			reductionDb: -12,
			oversubtraction: 2,
			smoothing: 0.6,
		});
		for (const options of [
			{ reductionDb: -60, oversubtraction: 1, smoothing: 0 },
			{ reductionDb: 0, oversubtraction: 4, smoothing: 0.99 },
		]) {
			expect(
				spectralDenoise({ samples, sampleRate: SAMPLE_RATE, options }).length,
			).toBe(samples.length);
		}
	});
});

test("static tone is untouched by the identity path", () => {
	// Guards the mirror-bin handling: an odd-phase tone must survive.
	const clean = tone({ seconds: 0.25, frequency: TONE_HZ, amplitude: 0.4 });
	const output = spectralDenoise({
		samples: clean,
		sampleRate: SAMPLE_RATE,
		profile: zeroProfile(),
		options: { reductionDb: 0 },
	});
	expect(
		toneAmplitude({
			samples: output,
			start: 0,
			end: output.length,
			frequency: TONE_HZ,
		}),
	).toBeCloseTo(0.4, 4);
});
