import { describe, expect, it } from "bun:test";
import { LIMITER_DEFAULTS, limit } from "..";

const SAMPLE_RATE = 48_000;

const sampleCount = (seconds: number): number =>
	Math.round(seconds * SAMPLE_RATE);

/** Seeded LCG white noise, uniform in [-amplitude, amplitude]. */
const noise = ({
	seconds,
	seed,
	amplitude = 1,
}: {
	seconds: number;
	seed: number;
	amplitude?: number;
}): Float32Array => {
	const samples = new Float32Array(sampleCount(seconds));
	let state = seed >>> 0;
	for (let i = 0; i < samples.length; i++) {
		state = (Math.imul(1664525, state) + 1013904223) >>> 0;
		const value = (state / 4294967296) * 2 - 1;
		samples[i] = value * amplitude;
	}
	return samples;
};

const sine = ({
	amplitude,
	seconds,
}: {
	amplitude: number;
	seconds: number;
}): Float32Array => {
	const samples = new Float32Array(sampleCount(seconds));
	for (let i = 0; i < samples.length; i++) {
		samples[i] = amplitude * Math.sin((2 * Math.PI * 1000 * i) / SAMPLE_RATE);
	}
	return samples;
};

const peakOf = (samples: Float32Array): number => {
	let peak = 0;
	for (let i = 0; i < samples.length; i++) {
		peak = Math.max(peak, Math.abs(samples[i] as number));
	}
	return peak;
};

const CEILING = 10 ** (-1 / 20);

describe("LIMITER_DEFAULTS", () => {
	it("has the documented ceiling and times", () => {
		expect(LIMITER_DEFAULTS).toEqual({
			ceilingDb: -1,
			lookaheadSeconds: 0.005,
			releaseSeconds: 0.05,
		});
	});
});

describe("limit", () => {
	it("holds hot white noise under the ceiling", () => {
		const input = noise({ seconds: 1, seed: 7 });
		expect(peakOf(input)).toBeGreaterThan(0.99);

		const [output] = limit({
			channels: [input],
			sampleRate: SAMPLE_RATE,
			options: { ceilingDb: -1 },
		});

		expect(peakOf(output)).toBeLessThanOrEqual(CEILING + 1e-6);
	});

	it("leaves a signal under the ceiling untouched", () => {
		const input = sine({ amplitude: 0.5, seconds: 0.5 });

		const [output] = limit({
			channels: [input],
			sampleRate: SAMPLE_RATE,
			options: { ceilingDb: -1 },
		});

		for (let i = 0; i < input.length; i++) {
			expect(
				Math.abs((output[i] as number) - (input[i] as number)),
			).toBeLessThanOrEqual(1e-6);
		}
	});

	it("applies one linked gain to every channel and keeps the length", () => {
		const left = noise({ seconds: 0.5, seed: 11 });
		const right = sine({ amplitude: 0.05, seconds: 0.5 });

		const [outLeft, outRight] = limit({
			channels: [left, right],
			sampleRate: SAMPLE_RATE,
			options: { ceilingDb: -3 },
		});

		expect(outLeft.length).toBe(left.length);
		expect(outRight.length).toBe(right.length);
		expect(peakOf(outLeft)).toBeLessThanOrEqual(10 ** (-3 / 20) + 1e-6);

		// The quiet right channel is pulled down by the left channel's gain: an
		// unlinked limiter would have left it alone.
		expect(peakOf(outRight)).toBeLessThan(0.05 * 0.99);
	});

	it("returns new buffers and never mutates the input", () => {
		const input = noise({ seconds: 0.2, seed: 21 });
		const before = Float32Array.from(input);

		const [output] = limit({ channels: [input], sampleRate: SAMPLE_RATE });

		expect(output).not.toBe(input);
		expect(input).toEqual(before);
	});

	it("returns [] for no channels and empty buffers for empty input", () => {
		expect(limit({ channels: [], sampleRate: SAMPLE_RATE })).toEqual([]);

		const outputs = limit({
			channels: [new Float32Array(0)],
			sampleRate: SAMPLE_RATE,
		});
		expect(outputs.length).toBe(1);
		expect(outputs[0].length).toBe(0);
	});

	it("throws RangeError on invalid options", () => {
		const input = noise({ seconds: 0.1, seed: 31 });
		const invalid: {
			sampleRate: number;
			options?: Partial<typeof LIMITER_DEFAULTS>;
		}[] = [
			{ sampleRate: 0 },
			{ sampleRate: SAMPLE_RATE, options: { ceilingDb: -25 } },
			{ sampleRate: SAMPLE_RATE, options: { ceilingDb: 1 } },
			{ sampleRate: SAMPLE_RATE, options: { ceilingDb: Number.NaN } },
			{ sampleRate: SAMPLE_RATE, options: { lookaheadSeconds: -0.001 } },
			{ sampleRate: SAMPLE_RATE, options: { lookaheadSeconds: 0.06 } },
			{ sampleRate: SAMPLE_RATE, options: { lookaheadSeconds: Number.NaN } },
			{ sampleRate: SAMPLE_RATE, options: { releaseSeconds: -1 } },
			{ sampleRate: SAMPLE_RATE, options: { releaseSeconds: Number.NaN } },
		];

		for (const { sampleRate, options } of invalid) {
			expect(() => limit({ channels: [input], sampleRate, options })).toThrow(
				RangeError,
			);
		}
	});

	it("throws RangeError on channels of different lengths", () => {
		expect(() =>
			limit({
				channels: [new Float32Array(10), new Float32Array(11)],
				sampleRate: SAMPLE_RATE,
			}),
		).toThrow(RangeError);
	});
});
