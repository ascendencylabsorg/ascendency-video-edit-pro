import { describe, expect, test } from "bun:test";
import { DENOISE_FRAME, learnNoiseProfile } from "..";
import {
	SAMPLE_RATE,
	gaussianNoise,
	mean,
	meanFramePower,
	secondsToSamples,
} from "./signals";

const NOISE_SIGMA = 0.01;
const TONE_AMPLITUDE = 0.5;

/** 1 s of noise alone, then 1 s of tone buried in the same noise bed. */
const buildSignal = (): Float32Array => {
	const samples = gaussianNoise({ seconds: 2, sigma: NOISE_SIGMA, seed: 21 });
	const toneStart = secondsToSamples({ seconds: 1 });
	for (let i = toneStart; i < samples.length; i++) {
		samples[i] =
			(samples[i] as number) +
			TONE_AMPLITUDE *
				Math.sin((2 * Math.PI * 1000 * (i - toneStart)) / SAMPLE_RATE);
	}
	return samples;
};

describe("learnNoiseProfile", () => {
	test("profile has one bin per half-spectrum bin", () => {
		const profile = learnNoiseProfile({
			samples: buildSignal(),
			sampleRate: SAMPLE_RATE,
		});
		expect(profile.length).toBe(DENOISE_FRAME / 2 + 1);
	});

	test("learns the quiet noise-only part, not the tone", () => {
		const signal = buildSignal();
		const profile = learnNoiseProfile({
			samples: signal,
			sampleRate: SAMPLE_RATE,
		});

		// Reference: the mean power of the frames that sit entirely inside the
		// noise-only first second.
		const reference = meanFramePower({
			samples: signal,
			start: 0,
			end: secondsToSamples({ seconds: 1 }),
		});

		const ratio = mean({ values: profile }) / mean({ values: reference });
		expect(ratio).toBeGreaterThan(0.7);
		expect(ratio).toBeLessThan(1.3);
	});

	test("returns a zero profile for input shorter than a frame", () => {
		const profile = learnNoiseProfile({
			samples: new Float32Array(600),
			sampleRate: SAMPLE_RATE,
		});
		expect(profile.length).toBe(DENOISE_FRAME / 2 + 1);
		expect(mean({ values: profile })).toBe(0);
	});

	test("validates the sample rate", () => {
		for (const sampleRate of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
			expect(() =>
				learnNoiseProfile({ samples: new Float32Array(4096), sampleRate }),
			).toThrow(RangeError);
		}
	});
});
