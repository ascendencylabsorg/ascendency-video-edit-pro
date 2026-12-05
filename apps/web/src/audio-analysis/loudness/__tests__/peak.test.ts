import { describe, expect, it } from "bun:test";
import {
	TRUE_PEAK_LIMIT_DB,
	TRUE_PEAK_OVERSAMPLE,
	samplePeakDb,
	truePeakDb,
} from "../peak";

const SAMPLE_RATE = 48000;

function sineChannel({
	seconds,
	amplitude,
	frequency,
	phase,
}: {
	seconds: number;
	amplitude: number;
	frequency: number;
	phase?: number;
}): Float32Array {
	const length = Math.round(seconds * SAMPLE_RATE);
	const samples = new Float32Array(length);
	const startPhase = phase ?? 0;
	for (let n = 0; n < length; n++) {
		samples[n] =
			amplitude *
			Math.sin((2 * Math.PI * frequency * n) / SAMPLE_RATE + startPhase);
	}
	return samples;
}

function noiseChannel({
	length,
	seed,
}: {
	length: number;
	seed: number;
}): Float32Array {
	// Seeded LCG so the noise is deterministic.
	let state = seed;
	const samples = new Float32Array(length);
	for (let n = 0; n < length; n++) {
		state = (state * 1664525 + 1013904223) % 4294967296;
		samples[n] = (state / 4294967296) * 2 - 1;
	}
	return samples;
}

describe("true peak constants", () => {
	it("exposes the oversampling factor and the delivery ceiling", () => {
		expect(TRUE_PEAK_OVERSAMPLE).toBe(4);
		expect(TRUE_PEAK_LIMIT_DB).toBe(-1);
	});
});

describe("samplePeakDb", () => {
	it("reads a 0.5 amplitude signal as -6.02 dBFS", () => {
		const channel = new Float32Array(100).fill(0.5);
		expect(samplePeakDb({ channels: [channel] })).toBeCloseTo(-6.02, 2);
	});

	it("returns -Infinity for digital silence", () => {
		expect(samplePeakDb({ channels: [new Float32Array(100)] })).toBe(-Infinity);
	});

	it("returns -Infinity when there are no channels", () => {
		expect(samplePeakDb({ channels: [] })).toBe(-Infinity);
	});
});

describe("truePeakDb", () => {
	it("sees the peak a 12 kHz / fs4 sine hides between samples", () => {
		const channel = sineChannel({
			seconds: 0.05,
			amplitude: 1,
			frequency: SAMPLE_RATE / 4,
			phase: Math.PI / 4,
		});

		expect(samplePeakDb({ channels: [channel] })).toBeCloseTo(-3.01, 1);
		expect(Math.abs(truePeakDb({ channels: [channel] }) - 0)).toBeLessThan(0.5);
	});

	it("agrees with the sample peak for a 1 kHz sine", () => {
		const channel = sineChannel({
			seconds: 0.05,
			amplitude: 0.5,
			frequency: 1000,
		});

		const samplePeak = samplePeakDb({ channels: [channel] });
		expect(samplePeak).toBeCloseTo(-6.02, 2);
		expect(
			Math.abs(truePeakDb({ channels: [channel] }) - samplePeak),
		).toBeLessThan(0.1);
	});

	it("reports the louder channel of a stereo pair", () => {
		const quiet = sineChannel({
			seconds: 0.05,
			amplitude: 0.1,
			frequency: 1000,
		});
		const loud = sineChannel({
			seconds: 0.05,
			amplitude: 0.5,
			frequency: 1000,
		});
		const expected = truePeakDb({ channels: [loud] });

		expect(expected).toBeGreaterThan(truePeakDb({ channels: [quiet] }));
		expect(truePeakDb({ channels: [quiet, loud] })).toBe(expected);
		expect(truePeakDb({ channels: [loud, quiet] })).toBe(expected);
	});

	it("is never below the sample peak for random noise", () => {
		const channel = noiseChannel({ length: 4800, seed: 12345 });
		const samplePeak = samplePeakDb({ channels: [channel] });

		expect(truePeakDb({ channels: [channel] })).toBeGreaterThanOrEqual(
			samplePeak,
		);
	});

	it("returns -Infinity for digital silence", () => {
		expect(truePeakDb({ channels: [new Float32Array(100)] })).toBe(-Infinity);
	});
});
