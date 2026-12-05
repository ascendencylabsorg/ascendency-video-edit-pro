import { describe, expect, it } from "bun:test";
import { applyBiquad, kWeightingFilters } from "../k-weighting";
import {
	ABSOLUTE_GATE_LUFS,
	RELATIVE_GATE_LU,
	gainToTarget,
	integratedLoudness,
} from "../integrated";

const TONE_HZ = 1000;

function sine({
	seconds,
	sampleRate,
	amplitude,
}: {
	seconds: number;
	sampleRate: number;
	amplitude: number;
}): Float32Array {
	const length = Math.round(seconds * sampleRate);
	const samples = new Float32Array(length);
	for (let n = 0; n < length; n++) {
		samples[n] = amplitude * Math.sin((2 * Math.PI * TONE_HZ * n) / sampleRate);
	}
	return samples;
}

function silence({
	seconds,
	sampleRate,
}: {
	seconds: number;
	sampleRate: number;
}): Float32Array {
	return new Float32Array(Math.round(seconds * sampleRate));
}

function amplitudeForDbfs(dbfs: number): number {
	return Math.pow(10, dbfs / 20);
}

function expectNear({
	actual,
	expected,
	tolerance,
}: {
	actual: number;
	expected: number;
	tolerance: number;
}) {
	expect(Number.isFinite(actual)).toBe(true);
	expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
}

describe("kWeightingFilters", () => {
	it("matches the published BS.1770-4 coefficients at 48 kHz", () => {
		const [stage1, stage2] = kWeightingFilters(48000);

		expect(stage1.b0).toBeCloseTo(1.53512485958697, 9);
		expect(stage1.b1).toBeCloseTo(-2.69169618940638, 9);
		expect(stage1.b2).toBeCloseTo(1.19839281085285, 9);
		expect(stage1.a1).toBeCloseTo(-1.69065929318241, 9);
		expect(stage1.a2).toBeCloseTo(0.73248077421585, 9);

		expect(stage2.b0).toBeCloseTo(1, 12);
		expect(stage2.b1).toBeCloseTo(-2, 12);
		expect(stage2.b2).toBeCloseTo(1, 12);
		expect(stage2.a1).toBeCloseTo(-1.99004745483398, 9);
		expect(stage2.a2).toBeCloseTo(0.99007225036621, 9);
	});

	it("stays within 1e-6 of the table", () => {
		const [stage1, stage2] = kWeightingFilters(48000);
		const table = [
			[stage1.b0, 1.53512485958697],
			[stage1.b1, -2.69169618940638],
			[stage1.b2, 1.19839281085285],
			[stage1.a1, -1.69065929318241],
			[stage1.a2, 0.73248077421585],
			[stage2.b0, 1],
			[stage2.b1, -2],
			[stage2.b2, 1],
			[stage2.a1, -1.99004745483398],
			[stage2.a2, 0.99007225036621],
		] as const;

		for (const [actual, expected] of table) {
			expect(Math.abs(actual - expected)).toBeLessThan(1e-6);
		}
	});
});

describe("applyBiquad", () => {
	it("returns a new array of the same length and leaves the input alone", () => {
		const input = new Float32Array([1, -0.5, 0.25, 0]);
		const copy = Float32Array.from(input);
		const filter = { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0 };

		const output = applyBiquad({ input, filter });

		expect(output).not.toBe(input);
		expect(output.length).toBe(input.length);
		expect(Array.from(output)).toEqual([1, -0.5, 0.25, 0]);
		expect(input).toEqual(copy);
	});

	it("applies the direct form I difference equation", () => {
		const input = new Float32Array([1, 0, 0, 0]);
		const filter = { b0: 1, b1: 0, b2: 0, a1: -0.5, a2: 0 };

		const output = applyBiquad({ input, filter });

		// y[0] = 1, then y[n] = -a1 * y[n-1] = 0.5 * y[n-1].
		expect(output[0]).toBeCloseTo(1, 12);
		expect(output[1]).toBeCloseTo(0.5, 12);
		expect(output[2]).toBeCloseTo(0.25, 12);
		expect(output[3]).toBeCloseTo(0.125, 12);
	});
});

describe("integratedLoudness", () => {
	it("reads a -23 dBFS stereo 1 kHz tone at 48 kHz as -23 LUFS", () => {
		const tone = sine({
			seconds: 20,
			sampleRate: 48000,
			amplitude: amplitudeForDbfs(-23),
		});
		const lufs = integratedLoudness({
			channels: [tone, tone],
			sampleRate: 48000,
		});
		expectNear({ actual: lufs, expected: -23, tolerance: 0.1 });
	});

	it("reads a -23 dBFS stereo 1 kHz tone at 44.1 kHz as -23 LUFS", () => {
		const tone = sine({
			seconds: 20,
			sampleRate: 44100,
			amplitude: amplitudeForDbfs(-23),
		});
		const lufs = integratedLoudness({
			channels: [tone, tone],
			sampleRate: 44100,
		});
		expectNear({ actual: lufs, expected: -23, tolerance: 0.1 });
	});

	it("reads a -33 dBFS stereo 1 kHz tone at 48 kHz as -33 LUFS", () => {
		const tone = sine({
			seconds: 20,
			sampleRate: 48000,
			amplitude: amplitudeForDbfs(-33),
		});
		const lufs = integratedLoudness({
			channels: [tone, tone],
			sampleRate: 48000,
		});
		expectNear({ actual: lufs, expected: -33, tolerance: 0.1 });
	});

	it("reads a -20 dBFS mono 1 kHz tone at 48 kHz as -23 LUFS", () => {
		const tone = sine({
			seconds: 20,
			sampleRate: 48000,
			amplitude: amplitudeForDbfs(-20),
		});
		const lufs = integratedLoudness({ channels: [tone], sampleRate: 48000 });
		expectNear({ actual: lufs, expected: -23, tolerance: 0.1 });
	});

	it("ignores a silenced half of the programme via gating", () => {
		const sampleRate = 48000;
		const tone = sine({
			seconds: 10,
			sampleRate,
			amplitude: amplitudeForDbfs(-23),
		});
		const quiet = silence({ seconds: 10, sampleRate });
		const programme = new Float32Array(tone.length + quiet.length);
		programme.set(tone, 0);
		programme.set(quiet, tone.length);

		const lufs = integratedLoudness({
			channels: [programme, programme],
			sampleRate,
		});
		expectNear({ actual: lufs, expected: -23, tolerance: 0.1 });
	});

	it("returns -Infinity for digital silence", () => {
		const samples = silence({ seconds: 5, sampleRate: 48000 });
		expect(
			integratedLoudness({ channels: [samples, samples], sampleRate: 48000 }),
		).toBe(-Infinity);
	});

	it("returns -Infinity when there is no complete 400 ms block", () => {
		const tone = sine({
			seconds: 0.2,
			sampleRate: 48000,
			amplitude: amplitudeForDbfs(-23),
		});
		expect(
			integratedLoudness({ channels: [tone, tone], sampleRate: 48000 }),
		).toBe(-Infinity);
	});

	it("uses the shortest channel when lengths differ", () => {
		const sampleRate = 48000;
		const long = sine({
			seconds: 20,
			sampleRate,
			amplitude: amplitudeForDbfs(-23),
		});
		const short = sine({
			seconds: 1,
			sampleRate,
			amplitude: amplitudeForDbfs(-23),
		});
		const lufs = integratedLoudness({ channels: [long, short], sampleRate });
		expectNear({ actual: lufs, expected: -23, tolerance: 0.1 });
	});

	it("throws for a non-positive sample rate", () => {
		expect(() =>
			integratedLoudness({
				channels: [new Float32Array(0)],
				sampleRate: 0,
			}),
		).toThrow(RangeError);
		expect(() =>
			integratedLoudness({
				channels: [new Float32Array(0)],
				sampleRate: -48000,
			}),
		).toThrow(RangeError);
		expect(() =>
			integratedLoudness({
				channels: [new Float32Array(0)],
				sampleRate: Number.NaN,
			}),
		).toThrow(RangeError);
	});

	it("throws for unsupported channel counts", () => {
		expect(() =>
			integratedLoudness({ channels: [], sampleRate: 48000 }),
		).toThrow(RangeError);
		expect(() =>
			integratedLoudness({
				channels: [
					new Float32Array(1),
					new Float32Array(1),
					new Float32Array(1),
				],
				sampleRate: 48000,
			}),
		).toThrow(RangeError);
	});

	it("exposes the BS.1770 gate constants", () => {
		expect(ABSOLUTE_GATE_LUFS).toBe(-70);
		expect(RELATIVE_GATE_LU).toBe(-10);
	});
});

describe("gainToTarget", () => {
	it("returns the dB gain needed to reach the target", () => {
		expect(gainToTarget({ measuredLufs: -23, targetLufs: -14 })).toBe(9);
	});

	it("returns 0 when the measurement is not finite", () => {
		expect(gainToTarget({ measuredLufs: -Infinity, targetLufs: -14 })).toBe(0);
		expect(gainToTarget({ measuredLufs: Number.NaN, targetLufs: -14 })).toBe(0);
	});
});
