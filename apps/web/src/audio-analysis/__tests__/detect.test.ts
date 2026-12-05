import { describe, expect, test } from "bun:test";
import { detectBeats, mixToMono } from "../detect";
import { clickTrack, whiteNoise } from "./synth";

const SAMPLE_RATE = 44100;

const hasBeatWithin = ({
	beats,
	time,
	tolerance,
}: {
	beats: number[];
	time: number;
	tolerance: number;
}): boolean => beats.some((beat) => Math.abs(beat - time) <= tolerance);

describe("detectBeats", () => {
	test("finds 120 BPM and lines up with the clicks", () => {
		const samples = clickTrack({
			bpm: 120,
			seconds: 20,
			sampleRate: SAMPLE_RATE,
		});
		const result = detectBeats({ samples, sampleRate: SAMPLE_RATE });
		expect(Math.abs(result.bpm - 120)).toBeLessThanOrEqual(1);

		const clickTimes: number[] = [];
		for (let time = 2; time <= 18; time += 0.5) clickTimes.push(time);
		const matched = clickTimes.filter((time) =>
			hasBeatWithin({ beats: result.beats, time, tolerance: 0.025 }),
		);
		expect(matched.length / clickTimes.length).toBeGreaterThanOrEqual(0.9);
	});

	test("finds 90 BPM", () => {
		const samples = clickTrack({
			bpm: 90,
			seconds: 20,
			sampleRate: SAMPLE_RATE,
		});
		const result = detectBeats({ samples, sampleRate: SAMPLE_RATE });
		expect(Math.abs(result.bpm - 90)).toBeLessThanOrEqual(1);
	});

	test("finds 150 BPM", () => {
		const samples = clickTrack({
			bpm: 150,
			seconds: 20,
			sampleRate: SAMPLE_RATE,
		});
		const result = detectBeats({ samples, sampleRate: SAMPLE_RATE });
		expect(Math.abs(result.bpm - 150)).toBeLessThanOrEqual(1.5);
	});

	test("reports silence as no beats", () => {
		const result = detectBeats({
			samples: new Float32Array(SAMPLE_RATE * 5),
			sampleRate: SAMPLE_RATE,
		});
		expect(result).toEqual({ bpm: 0, confidence: 0, beats: [] });
	});

	test("reports a too-short buffer as no beats", () => {
		const result = detectBeats({
			samples: new Float32Array(1000),
			sampleRate: SAMPLE_RATE,
		});
		expect(result.bpm).toBe(0);
		expect(result.beats).toEqual([]);
	});

	test("rejects a non-positive or non-finite sample rate", () => {
		expect(() =>
			detectBeats({ samples: new Float32Array(4096), sampleRate: 0 }),
		).toThrow(RangeError);
		expect(() =>
			detectBeats({
				samples: new Float32Array(4096),
				sampleRate: Number.NaN,
			}),
		).toThrow(RangeError);
	});

	test("is more confident on clicks than on white noise", () => {
		const clicks = detectBeats({
			samples: clickTrack({ bpm: 120, seconds: 20, sampleRate: SAMPLE_RATE }),
			sampleRate: SAMPLE_RATE,
		});
		const noise = detectBeats({
			samples: whiteNoise({ seconds: 20, sampleRate: SAMPLE_RATE, seed: 7 }),
			sampleRate: SAMPLE_RATE,
		});
		expect(clicks.confidence).toBeGreaterThan(noise.confidence);
	});

	test("detects 30 s of clicks within 1.5 s", () => {
		const samples = clickTrack({
			bpm: 120,
			seconds: 30,
			sampleRate: SAMPLE_RATE,
		});
		const startedAt = performance.now();
		const result = detectBeats({ samples, sampleRate: SAMPLE_RATE });
		const elapsed = performance.now() - startedAt;
		expect(result.bpm).toBeGreaterThan(0);
		expect(elapsed).toBeLessThan(1500);
	});
});

describe("mixToMono", () => {
	test("averages channels, using the shortest length", () => {
		const mono = mixToMono([
			new Float32Array([1, 3]),
			new Float32Array([3, 5, 7]),
		]);
		expect(Array.from(mono)).toEqual([2, 4]);
	});

	test("returns an empty array for no channels", () => {
		expect(mixToMono([]).length).toBe(0);
	});
});
