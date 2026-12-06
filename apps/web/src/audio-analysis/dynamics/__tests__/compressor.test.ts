import { describe, expect, it } from "bun:test";
import { COMPRESSOR_DEFAULTS, compress, compressorGainDb } from "..";

const SAMPLE_RATE = 48_000;
const TONE_HZ = 1000;

const sampleCount = (seconds: number): number =>
	Math.round(seconds * SAMPLE_RATE);

/** A sine at `amplitudeDb` dBFS (the peak, not the RMS). */
const sine = ({
	amplitudeDb,
	seconds,
	phaseSeconds = 0,
}: {
	amplitudeDb: number;
	seconds: number;
	phaseSeconds?: number;
}): Float32Array => {
	const amplitude = 10 ** (amplitudeDb / 20);
	const samples = new Float32Array(sampleCount(seconds));
	for (let i = 0; i < samples.length; i++) {
		samples[i] =
			amplitude *
			Math.sin(
				(2 * Math.PI * TONE_HZ * (i + phaseSeconds * SAMPLE_RATE)) /
					SAMPLE_RATE,
			);
	}
	return samples;
};

const peakOf = ({
	samples,
	start = 0,
	end = samples.length,
}: {
	samples: Float32Array;
	start?: number;
	end?: number;
}): number => {
	let peak = 0;
	for (let i = start; i < end; i++) {
		peak = Math.max(peak, Math.abs(samples[i] as number));
	}
	return peak;
};

const peakDb = (samples: Float32Array): number =>
	20 * Math.log10(peakOf({ samples }));

/**
 * Gain the compressor is applying around `index`, measured as the ratio of the
 * peaks over the last cycle of input and output.
 */
const gainDbAround = ({
	input,
	output,
	index,
}: {
	input: Float32Array;
	output: Float32Array;
	index: number;
}): number => {
	const start = index - 47;
	const inputPeak = peakOf({ samples: input, start, end: index + 1 });
	const outputPeak = peakOf({ samples: output, start, end: index + 1 });
	return 20 * Math.log10(outputPeak / inputPeak);
};

describe("COMPRESSOR_DEFAULTS", () => {
	it("has the documented curve and times", () => {
		expect(COMPRESSOR_DEFAULTS).toEqual({
			thresholdDb: -20,
			ratio: 3,
			kneeDb: 6,
			attackSeconds: 0.01,
			releaseSeconds: 0.15,
			makeupDb: "auto",
		});
	});
});

describe("compressorGainDb", () => {
	it("leaves inputs below the knee untouched", () => {
		expect(
			compressorGainDb({
				inputDb: -40,
				thresholdDb: -20,
				ratio: 4,
				kneeDb: 6,
			}),
		).toBe(0);
	});

	it("applies the ratio above a hard knee", () => {
		// 20 dB over a 4:1 threshold turns into 5 dB over it.
		expect(
			compressorGainDb({
				inputDb: 0,
				thresholdDb: -20,
				ratio: 4,
				kneeDb: 0,
			}),
		).toBeCloseTo(-15, 12);
	});

	it("joins the knee to both outer curves", () => {
		const thresholdDb = -20;
		const ratio = 4;
		const kneeDb = 8;

		const lower = thresholdDb - kneeDb / 2;
		const upper = thresholdDb + kneeDb / 2;

		// At the lower edge the knee reaches the untouched curve: 0 dB.
		expect(
			compressorGainDb({ inputDb: lower, thresholdDb, ratio, kneeDb }),
		).toBeCloseTo(0, 9);

		// At the upper edge it reaches `threshold + offset / ratio - input`.
		const aboveKnee = thresholdDb + (upper - thresholdDb) / ratio - upper;
		expect(
			compressorGainDb({ inputDb: upper, thresholdDb, ratio, kneeDb }),
		).toBeCloseTo(aboveKnee, 9);
	});

	it("never increases the gain as the input rises", () => {
		let previous = Number.POSITIVE_INFINITY;
		for (let inputDb = -80; inputDb <= 10; inputDb += 0.25) {
			const gainDb = compressorGainDb({
				inputDb,
				thresholdDb: -20,
				ratio: 4,
				kneeDb: 6,
			});
			expect(gainDb).toBeLessThanOrEqual(previous + 1e-12);
			expect(gainDb).toBeLessThanOrEqual(0);
			previous = gainDb;
		}
	});
});

describe("compress", () => {
	it("pulls a -6 dBFS tone down to the static curve's level", () => {
		const input = sine({ amplitudeDb: -6, seconds: 1 });
		const outputs = compress({
			channels: [input],
			sampleRate: SAMPLE_RATE,
			options: {
				thresholdDb: -20,
				ratio: 4,
				kneeDb: 0,
				makeupDb: 0,
			},
		});
		const output = outputs[0];

		// 14 dB over the threshold at 4:1 leaves -20 + 14 / 4 = -16.5 dBFS.
		const steadyPeak = peakOf({
			samples: output,
			start: sampleCount(0.5),
			end: output.length,
		});
		expect(Math.abs(20 * Math.log10(steadyPeak) - -16.5)).toBeLessThanOrEqual(
			0.5,
		);
	});

	it("leaves a tone below the threshold alone", () => {
		const input = sine({ amplitudeDb: -40, seconds: 0.5 });
		const outputs = compress({
			channels: [input],
			sampleRate: SAMPLE_RATE,
			options: {
				thresholdDb: -20,
				ratio: 4,
				kneeDb: 0,
				makeupDb: 0,
			},
		});
		const output = outputs[0];

		expect(Math.abs(peakDb(output) - peakDb(input))).toBeLessThanOrEqual(0.01);
	});

	it("reaches 90% of its reduction within five attack times", () => {
		const attackSeconds = 0.01;
		const stepIndex = sampleCount(0.25);
		const step = new Float32Array(sampleCount(1));
		step.set(sine({ amplitudeDb: -40, seconds: 0.25 }), 0);
		step.set(
			sine({ amplitudeDb: -6, seconds: 0.75, phaseSeconds: 0.25 }),
			stepIndex,
		);

		const [output] = compress({
			channels: [step],
			sampleRate: SAMPLE_RATE,
			options: {
				thresholdDb: -20,
				ratio: 4,
				kneeDb: 0,
				attackSeconds,
				makeupDb: 0,
			},
		});

		const finalReduction = gainDbAround({
			input: step,
			output,
			index: output.length - 1,
		});
		expect(finalReduction).toBeLessThan(-9);

		let ninetyPercentAt = -1;
		for (let i = stepIndex + 48; i < output.length; i++) {
			const gainDb = gainDbAround({ input: step, output, index: i });
			if (gainDb <= 0.9 * finalReduction) {
				ninetyPercentAt = i;
				break;
			}
		}

		expect(ninetyPercentAt).toBeGreaterThan(0);
		expect((ninetyPercentAt - stepIndex) / SAMPLE_RATE).toBeLessThanOrEqual(
			5 * attackSeconds,
		);
	});

	it("applies one linked gain to every channel", () => {
		const left = sine({ amplitudeDb: -6, seconds: 0.5 });
		const right = new Float32Array(left.length);
		for (let i = 0; i < left.length; i++) {
			right[i] = 0.5 * (left[i] as number);
		}

		const [outLeft, outRight] = compress({
			channels: [left, right],
			sampleRate: SAMPLE_RATE,
			options: { thresholdDb: -30, ratio: 4, kneeDb: 0, makeupDb: 0 },
		});

		for (let i = 0; i < outLeft.length; i++) {
			const expected = 0.5 * (outLeft[i] as number);
			expect(Math.abs((outRight[i] as number) - expected)).toBeLessThanOrEqual(
				1e-6,
			);
		}
	});

	it("returns new buffers and never mutates the input", () => {
		const input = sine({ amplitudeDb: -6, seconds: 0.2 });
		const before = Float32Array.from(input);

		const outputs = compress({
			channels: [input],
			sampleRate: SAMPLE_RATE,
		});
		const output = outputs[0];

		expect(output).not.toBe(input);
		expect(input).toEqual(before);
	});

	it("returns [] for no channels and empty buffers for empty input", () => {
		expect(compress({ channels: [], sampleRate: SAMPLE_RATE })).toEqual([]);

		const outputs = compress({
			channels: [new Float32Array(0)],
			sampleRate: SAMPLE_RATE,
		});
		expect(outputs.length).toBe(1);
		expect(outputs[0].length).toBe(0);
	});

	it("throws RangeError on invalid options", () => {
		const input = sine({ amplitudeDb: -6, seconds: 0.1 });
		const invalid: {
			sampleRate: number;
			options?: Partial<typeof COMPRESSOR_DEFAULTS>;
		}[] = [
			{ sampleRate: 0 },
			{ sampleRate: -1 },
			{ sampleRate: Number.NaN },
			{ sampleRate: SAMPLE_RATE, options: { ratio: 0.5 } },
			{ sampleRate: SAMPLE_RATE, options: { ratio: Number.NaN } },
			{ sampleRate: SAMPLE_RATE, options: { kneeDb: -1 } },
			{ sampleRate: SAMPLE_RATE, options: { kneeDb: Number.NaN } },
			{ sampleRate: SAMPLE_RATE, options: { attackSeconds: -0.001 } },
			{ sampleRate: SAMPLE_RATE, options: { releaseSeconds: -1 } },
			{ sampleRate: SAMPLE_RATE, options: { thresholdDb: 1 } },
			{ sampleRate: SAMPLE_RATE, options: { thresholdDb: Number.NaN } },
		];

		for (const { sampleRate, options } of invalid) {
			expect(() =>
				compress({ channels: [input], sampleRate, options }),
			).toThrow(RangeError);
		}
	});

	it("throws RangeError on channels of different lengths", () => {
		expect(() =>
			compress({
				channels: [new Float32Array(10), new Float32Array(11)],
				sampleRate: SAMPLE_RATE,
			}),
		).toThrow(RangeError);
	});
});
