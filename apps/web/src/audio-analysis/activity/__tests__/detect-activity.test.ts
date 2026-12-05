import { describe, expect, test } from "bun:test";
import {
	ACTIVITY_FRAME_SECONDS,
	DEFAULT_ACTIVITY_OPTIONS,
	detectActivity,
	frameLevelsDb,
	type TimeRange,
} from "../detect-activity";

const SAMPLE_RATE = 48000;
const TONE_HZ = 440;

const sampleCount = (seconds: number): number =>
	Math.max(0, Math.round(seconds * SAMPLE_RATE));

const silence = (seconds: number): Float32Array =>
	new Float32Array(sampleCount(seconds));

const tone = ({
	seconds,
	amplitude,
}: {
	seconds: number;
	amplitude: number;
}): Float32Array => {
	const samples = silence(seconds);
	for (let i = 0; i < samples.length; i++) {
		samples[i] =
			amplitude * Math.sin((2 * Math.PI * TONE_HZ * i) / SAMPLE_RATE);
	}
	return samples;
};

/** A sine at a frequency that divides the frame, for exact per-frame levels. */
const sineAt = ({
	frequency,
	seconds,
	amplitude,
}: {
	frequency: number;
	seconds: number;
	amplitude: number;
}): Float32Array => {
	const samples = silence(seconds);
	for (let i = 0; i < samples.length; i++) {
		samples[i] =
			amplitude * Math.sin((2 * Math.PI * frequency * i) / SAMPLE_RATE);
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

/** Sine amplitude that produces the requested per-frame RMS level in dBFS. */
const amplitudeForDb = (db: number): number => Math.SQRT2 * 10 ** (db / 20);

/** Seeded LCG white noise, scaled to a target RMS in dBFS. */
const noiseAtDb = ({
	seconds,
	db,
	seed = 1,
}: {
	seconds: number;
	db: number;
	seed?: number;
}): Float32Array => {
	const samples = silence(seconds);
	let state = seed >>> 0;
	let sum = 0;
	for (let i = 0; i < samples.length; i++) {
		state = (Math.imul(1664525, state) + 1013904223) >>> 0;
		const value = (state / 4294967296) * 2 - 1;
		samples[i] = value;
		sum += value * value;
	}
	const rms = Math.sqrt(sum / samples.length);
	const gain = rms === 0 ? 0 : 10 ** (db / 20) / rms;
	for (let i = 0; i < samples.length; i++) {
		samples[i] = (samples[i] as number) * gain;
	}
	return samples;
};

const expectRanges = ({
	actual,
	expected,
	tolerance = 0.005,
}: {
	actual: TimeRange[];
	expected: Array<[number, number]>;
	tolerance?: number;
}) => {
	expect(actual.length).toBe(expected.length);
	for (let i = 0; i < expected.length; i++) {
		const [start, end] = expected[i] as [number, number];
		const range = actual[i] as TimeRange;
		expect(Math.abs(range.start - start)).toBeLessThanOrEqual(tolerance);
		expect(Math.abs(range.end - end)).toBeLessThanOrEqual(tolerance);
	}
};

describe("frameLevelsDb", () => {
	test("gives roughly -3 dB per frame for a full-scale sine", () => {
		const levels = frameLevelsDb({
			samples: sineAt({ frequency: 50, seconds: 0.5, amplitude: 1 }),
			sampleRate: SAMPLE_RATE,
		});
		expect(levels.length).toBe(
			Math.floor(
				sampleCount(0.5) / Math.round(ACTIVITY_FRAME_SECONDS * SAMPLE_RATE),
			),
		);
		for (const level of levels) {
			expect(Math.abs(level - -3.0103)).toBeLessThanOrEqual(0.1);
		}
	});

	test("reports digital silence as -200 dB", () => {
		const levels = frameLevelsDb({
			samples: silence(0.2),
			sampleRate: SAMPLE_RATE,
		});
		expect(levels.length).toBe(10);
		for (const level of levels) {
			expect(level).toBeCloseTo(-200, 5);
		}
	});

	test("drops the partial tail frame", () => {
		// 0.2 s = 10 frames; 300 extra samples are not a whole frame.
		const levels = frameLevelsDb({
			samples: new Float32Array(sampleCount(0.2) + 300),
			sampleRate: SAMPLE_RATE,
		});
		expect(levels.length).toBe(10);
	});
});

describe("detectActivity", () => {
	test("finds a tone between two silences and pads it", () => {
		const samples = concat(
			silence(1),
			tone({ seconds: 1, amplitude: 0.5 }),
			silence(1),
		);
		const result = detectActivity({
			channels: [samples],
			sampleRate: SAMPLE_RATE,
		});

		expect(result.duration).toBeCloseTo(3, 6);
		expectRanges({
			actual: result.active,
			expected: [[0.92, 2.08]],
			tolerance: 0.021,
		});
		expectRanges({
			actual: result.silent,
			expected: [
				[0, 0.92],
				[2.08, 3],
			],
			tolerance: 0.021,
		});
	});

	test("uses 20 ms frames and ignores the partial tail", () => {
		expect(ACTIVITY_FRAME_SECONDS).toBe(0.02);
		const samples = concat(silence(0.5), new Float32Array(17));
		const result = detectActivity({
			channels: [samples],
			sampleRate: SAMPLE_RATE,
		});
		expect(result.duration).toBeCloseTo(0.5, 6);
	});

	test("merges two bursts separated by less than the hangover", () => {
		const samples = concat(
			tone({ seconds: 0.5, amplitude: 0.5 }),
			silence(0.2),
			tone({ seconds: 0.5, amplitude: 0.5 }),
		);
		const result = detectActivity({
			channels: [samples],
			sampleRate: SAMPLE_RATE,
		});
		expect(result.active.length).toBe(1);
		const range = result.active[0] as TimeRange;
		expect(range.start).toBeCloseTo(0, 6);
		expect(range.end).toBeCloseTo(1.2, 6);
	});

	test("keeps two bursts separated by more than the hangover", () => {
		const samples = concat(
			tone({ seconds: 0.5, amplitude: 0.5 }),
			silence(0.6),
			tone({ seconds: 0.5, amplitude: 0.5 }),
			silence(0.2),
		);
		const result = detectActivity({
			channels: [samples],
			sampleRate: SAMPLE_RATE,
		});
		expectRanges({
			actual: result.active,
			expected: [
				[0, 0.58],
				[1.02, 1.68],
			],
		});
		expectRanges({
			actual: result.silent,
			expected: [
				[0.58, 1.02],
				[1.68, 1.8],
			],
		});
	});

	test("drops a blip shorter than minActiveSeconds", () => {
		const samples = concat(
			silence(1),
			tone({ seconds: 0.04, amplitude: 0.9 }),
			silence(0.96),
		);
		const result = detectActivity({
			channels: [samples],
			sampleRate: SAMPLE_RATE,
		});
		expect(result.active).toEqual([]);
		expectRanges({
			actual: result.silent,
			expected: [[0, 2]],
			tolerance: 0.005,
		});
	});

	test("stays active through a dip above threshold minus hysteresis", () => {
		const samples = concat(
			tone({ seconds: 0.3, amplitude: amplitudeForDb(-30) }),
			tone({ seconds: 0.3, amplitude: amplitudeForDb(-43) }),
		);
		const result = detectActivity({
			channels: [samples],
			sampleRate: SAMPLE_RATE,
		});
		expect(result.active.length).toBe(1);
		const range = result.active[0] as TimeRange;
		expect(range.start).toBeCloseTo(0, 6);
		expect(range.end).toBeCloseTo(0.6, 6);
		expect(result.silent).toEqual([]);
	});

	test("closes the run once the level falls below threshold minus hysteresis", () => {
		const samples = concat(
			tone({ seconds: 0.3, amplitude: amplitudeForDb(-30) }),
			tone({ seconds: 0.3, amplitude: amplitudeForDb(-50) }),
		);
		const result = detectActivity({
			channels: [samples],
			sampleRate: SAMPLE_RATE,
		});
		expect(result.active.length).toBe(1);
		const range = result.active[0] as TimeRange;
		expect(range.start).toBeCloseTo(0, 6);
		expect(range.end).toBeCloseTo(0.38, 6);
		expectRanges({ actual: result.silent, expected: [[0.38, 0.6]] });
	});

	test("ignores a quiet room floor at -60 dBFS", () => {
		const samples = noiseAtDb({ seconds: 1, db: -60 });
		const result = detectActivity({
			channels: [samples],
			sampleRate: SAMPLE_RATE,
		});
		expect(result.active).toEqual([]);
		expectRanges({ actual: result.silent, expected: [[0, 1]] });
	});

	test("honours a lower threshold override", () => {
		const samples = noiseAtDb({ seconds: 1, db: -60 });
		const result = detectActivity({
			channels: [samples],
			sampleRate: SAMPLE_RATE,
			options: { thresholdDb: -70 },
		});
		expect(result.active.length).toBe(1);
		const range = result.active[0] as TimeRange;
		expect(range.start).toBeCloseTo(0, 6);
		expect(range.end).toBeCloseTo(1, 6);
	});

	test("mixes channels over the shortest channel", () => {
		const result = detectActivity({
			channels: [
				tone({ seconds: 1, amplitude: 0.5 }),
				tone({ seconds: 0.5, amplitude: 0.5 }),
			],
			sampleRate: SAMPLE_RATE,
		});
		expect(result.duration).toBeCloseTo(0.5, 6);
		expect(result.active.length).toBe(1);
	});

	test("averages channels when mixing to mono", () => {
		const left = tone({ seconds: 1, amplitude: 0.5 });
		const right = left.map((sample) => -sample) as Float32Array;
		const result = detectActivity({
			channels: [left, right],
			sampleRate: SAMPLE_RATE,
		});
		expect(result.active).toEqual([]);
		expectRanges({ actual: result.silent, expected: [[0, 1]] });
	});

	test("rejects a non-positive or non-finite sample rate", () => {
		expect(() =>
			detectActivity({
				channels: [tone({ seconds: 1, amplitude: 0.5 })],
				sampleRate: 0,
			}),
		).toThrow(RangeError);
		expect(() =>
			detectActivity({
				channels: [tone({ seconds: 1, amplitude: 0.5 })],
				sampleRate: Number.NaN,
			}),
		).toThrow(RangeError);
	});

	test("returns an empty result for no channels", () => {
		const result = detectActivity({ channels: [], sampleRate: SAMPLE_RATE });
		expect(result).toEqual({ active: [], silent: [], duration: 0 });
	});

	test("returns an empty result for no full frame", () => {
		const result = detectActivity({
			channels: [new Float32Array(100)],
			sampleRate: SAMPLE_RATE,
		});
		expect(result).toEqual({ active: [], silent: [], duration: 0 });
	});

	test("exposes the documented defaults", () => {
		expect(DEFAULT_ACTIVITY_OPTIONS).toEqual({
			thresholdDb: -40,
			hysteresisDb: 6,
			minSilenceSeconds: 0.35,
			minActiveSeconds: 0.1,
			padSeconds: 0.08,
		});
	});
});
