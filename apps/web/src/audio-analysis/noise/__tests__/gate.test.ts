import { describe, expect, test } from "bun:test";
import { GATE_DEFAULTS, applyNoiseGate, dbToGain } from "..";

const SAMPLE_RATE = 48000;
const NOISE_AMPLITUDE = 0.01;
const TONE_HZ = 1000;
const TONE_AMPLITUDE = 0.5;
const REDUCTION_DB = -18;

const sampleCount = (seconds: number): number =>
	Math.round(seconds * SAMPLE_RATE);

/** Seeded LCG white noise, uniform in [-amplitude, amplitude]. */
const noise = ({
	seconds,
	seed,
}: {
	seconds: number;
	seed: number;
}): Float32Array => {
	const samples = new Float32Array(sampleCount(seconds));
	let state = seed >>> 0;
	for (let i = 0; i < samples.length; i++) {
		state = (Math.imul(1664525, state) + 1013904223) >>> 0;
		const value = (state / 4294967296) * 2 - 1;
		samples[i] = value * NOISE_AMPLITUDE;
	}
	return samples;
};

const tone = (seconds: number): Float32Array => {
	const samples = new Float32Array(sampleCount(seconds));
	for (let i = 0; i < samples.length; i++) {
		samples[i] =
			TONE_AMPLITUDE * Math.sin((2 * Math.PI * TONE_HZ * i) / SAMPLE_RATE);
	}
	return samples;
};

const concat = (...parts: Float32Array[]): Float32Array => {
	let length = 0;
	for (const part of parts) length += part.length;
	const out = new Float32Array(length);
	let offset = 0;
	for (const part of parts) {
		out.set(part, offset);
		offset += part.length;
	}
	return out;
};

/** 1 s hiss, 0.5 s of tone, then 1 s of hiss again. */
const buildSignal = (): Float32Array =>
	concat(
		noise({ seconds: 1, seed: 1 }),
		tone(0.5),
		noise({ seconds: 1, seed: 2 }),
	);

const rms = ({
	samples,
	start,
	end,
}: {
	samples: Float32Array;
	start: number;
	end: number;
}): number => {
	let sum = 0;
	for (let i = start; i < end; i++) {
		const sample = samples[i] as number;
		sum += sample * sample;
	}
	return Math.sqrt(sum / (end - start));
};

const maxDifference = ({
	a,
	b,
	start,
	end,
}: {
	a: Float32Array;
	b: Float32Array;
	start: number;
	end: number;
}): number => {
	let max = 0;
	for (let i = start; i < end; i++) {
		max = Math.max(max, Math.abs((a[i] as number) - (b[i] as number)));
	}
	return max;
};

describe("dbToGain", () => {
	test("maps 0 dB to unity", () => {
		expect(dbToGain({ db: 0 })).toBe(1);
	});

	test("maps -18 dB to about 0.126", () => {
		expect(Math.abs(dbToGain({ db: -18 }) - 0.12589254117941673)).toBeLessThan(
			1e-12,
		);
	});

	test("maps +6 dB to about 2", () => {
		expect(Math.abs(dbToGain({ db: 6 }) - 1.9952623149688795)).toBeLessThan(
			1e-12,
		);
	});
});

describe("GATE_DEFAULTS", () => {
	test("has the documented reduction and times", () => {
		expect(GATE_DEFAULTS).toEqual({
			reductionDb: -18,
			attackSeconds: 0.005,
			holdSeconds: 0.08,
			releaseSeconds: 0.12,
		});
	});
});

describe("applyNoiseGate", () => {
	const input = buildSignal();
	const output = applyNoiseGate({ samples: input, sampleRate: SAMPLE_RATE });

	// Layout: hiss [0, 1 s), tone [1 s, 1.5 s), hiss [1.5 s, 2.5 s).
	const toneStart = sampleCount(1);
	const toneEnd = sampleCount(1.5);

	test("leaves the middle of the tone untouched (gate fully open)", () => {
		const diff = maxDifference({
			a: input,
			b: output,
			start: toneStart + sampleCount(0.05),
			end: toneEnd - sampleCount(0.05),
		});
		expect(diff).toBeLessThanOrEqual(1e-6);
	});

	test("stays open for the hold right after the tone ends", () => {
		const diff = maxDifference({
			a: input,
			b: output,
			start: toneEnd,
			end: toneEnd + sampleCount(0.02),
		});
		expect(diff).toBeLessThanOrEqual(1e-6);
	});

	test("attenuates the leading hiss to the reduction gain", () => {
		const ratio =
			rms({ samples: output, start: 0, end: sampleCount(0.5) }) /
			rms({ samples: input, start: 0, end: sampleCount(0.5) });
		const expected = dbToGain({ db: REDUCTION_DB });
		expect(Math.abs(ratio - expected) / expected).toBeLessThanOrEqual(0.1);
	});

	test("attenuates the last 0.5 s of hiss to the reduction gain", () => {
		const start = sampleCount(2);
		const ratio =
			rms({ samples: output, start, end: start + sampleCount(0.5) }) /
			rms({ samples: input, start, end: start + sampleCount(0.5) });
		const expected = dbToGain({ db: REDUCTION_DB });
		expect(Math.abs(ratio - expected) / expected).toBeLessThanOrEqual(0.1);
	});

	test("ramps the gain in across the attack", () => {
		// Whole cycles into the tone: sample 12 is the first positive peak and
		// sample 204 the peak four cycles later (4.25 cycles in).
		const early =
			(output[toneStart + 12] as number) / (input[toneStart + 12] as number);
		const later =
			(output[toneStart + 204] as number) / (input[toneStart + 204] as number);

		expect(early).toBeGreaterThan(0.1);
		expect(early).toBeLessThan(0.5);
		expect(later).toBeGreaterThan(early);
		expect(later).toBeLessThan(1);

		// 6 ms in the ramp is complete: unity gain for the rest of the tone.
		const diff = maxDifference({
			a: input,
			b: output,
			start: toneStart + sampleCount(0.006),
			end: toneStart + sampleCount(0.007),
		});
		expect(diff).toBeLessThanOrEqual(1e-6);
	});

	test("a zero reduction leaves every sample untouched", () => {
		const signal = buildSignal();
		const result = applyNoiseGate({
			samples: signal,
			sampleRate: SAMPLE_RATE,
			options: { reductionDb: 0 },
		});
		expect(result.length).toBe(signal.length);
		for (let i = 0; i < signal.length; i++) {
			expect(result[i]).toBe(signal[i] as number);
		}
	});

	test("does not mutate the input", () => {
		const signal = buildSignal();
		const before = Float32Array.from(signal);
		applyNoiseGate({ samples: signal, sampleRate: SAMPLE_RATE });
		expect(signal).toEqual(before);
	});

	test("returns an empty buffer for empty input", () => {
		const result = applyNoiseGate({
			samples: new Float32Array(0),
			sampleRate: SAMPLE_RATE,
		});
		expect(result.length).toBe(0);
	});

	test("accepts an explicit threshold", () => {
		const signal = tone(0.2);
		// A -10 dB threshold sits under the tone's 0.5 peak, so it opens.
		const result = applyNoiseGate({
			samples: signal,
			sampleRate: SAMPLE_RATE,
			options: { thresholdDb: -10 },
		});
		const diff = maxDifference({
			a: signal,
			b: result,
			start: sampleCount(0.02),
			end: sampleCount(0.1),
		});
		expect(diff).toBeLessThanOrEqual(1e-6);
	});

	test("throws on a non-positive sample rate", () => {
		const signal = tone(0.1);
		expect(() => applyNoiseGate({ samples: signal, sampleRate: 0 })).toThrow(
			RangeError,
		);
		expect(() => applyNoiseGate({ samples: signal, sampleRate: -1 })).toThrow(
			RangeError,
		);
	});

	test("throws on a reduction above 0 dB or below -100 dB", () => {
		const signal = tone(0.1);
		for (const reductionDb of [0.1, 1, -100.5, -101]) {
			expect(() =>
				applyNoiseGate({
					samples: signal,
					sampleRate: SAMPLE_RATE,
					options: { reductionDb },
				}),
			).toThrow(RangeError);
		}
	});

	test("throws on negative times", () => {
		const signal = tone(0.1);
		for (const options of [
			{ attackSeconds: -0.001 },
			{ holdSeconds: -1 },
			{ releaseSeconds: -1 },
		]) {
			expect(() =>
				applyNoiseGate({ samples: signal, sampleRate: SAMPLE_RATE, options }),
			).toThrow(RangeError);
		}
	});

	test("throws on a non-finite threshold", () => {
		const signal = tone(0.1);
		expect(() =>
			applyNoiseGate({
				samples: signal,
				sampleRate: SAMPLE_RATE,
				options: { thresholdDb: Number.NaN },
			}),
		).toThrow(RangeError);
	});
});

test("stays closed on Gaussian hiss whose peaks sit well above its RMS", () => {
	let seed = 12345;
	const random = () =>
		(seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
	const sampleRate = 48_000;
	const samples = new Float32Array(sampleRate * 2);
	for (let i = 0; i < samples.length; i++) {
		const u = Math.max(random(), 1e-12);
		const v = random();
		samples[i] = 0.01 * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
	}
	const rms = (values: Float32Array) =>
		Math.sqrt(
			values.reduce((sum, value) => sum + value * value, 0) / values.length,
		);

	const gated = applyNoiseGate({ samples, sampleRate });

	expect(rms(gated) / rms(samples)).toBeLessThan(dbToGain({ db: -18 }) * 1.25);
});
