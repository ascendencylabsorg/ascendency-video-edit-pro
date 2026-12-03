import { describe, expect, test } from "bun:test";
import { limitPeaks, measureIntegratedLoudness, normalizeLoudness } from "./loudness";

const RATE = 48000;

function sine({ amplitude, frequency = 997, seconds = 3 }: { amplitude: number; frequency?: number; seconds?: number }): Float32Array {
	const samples = new Float32Array(Math.round(seconds * RATE));
	for (let index = 0; index < samples.length; index++) samples[index] = amplitude * Math.sin((2 * Math.PI * frequency * index) / RATE);
	return samples;
}

function peak(channels: Float32Array[]): number {
	return Math.max(...channels.map((channel) => channel.reduce((max, value) => Math.max(max, Math.abs(value)), 0)));
}

describe("integrated loudness (ITU-R BS.1770)", () => {
	test("a 997 Hz sine at 0 dBFS in one channel reads -3.01 LUFS (the standard's own calibration)", () => {
		expect(measureIntegratedLoudness({ channels: [sine({ amplitude: 1 })], sampleRate: RATE })).toBeCloseTo(-3.01, 1);
	});

	test("the same sine on both channels at -20 dBFS reads -20 LUFS", () => {
		const amplitude = 10 ** (-20 / 20);
		const loudness = measureIntegratedLoudness({ channels: [sine({ amplitude }), sine({ amplitude })], sampleRate: RATE });
		expect(Math.abs(loudness - -20)).toBeLessThan(0.15);
	});

	test("silence is -Infinity and quiet gaps do not drag the reading down (gating)", () => {
		expect(measureIntegratedLoudness({ channels: [new Float32Array(RATE * 2)], sampleRate: RATE })).toBe(Number.NEGATIVE_INFINITY);
		const tone = sine({ amplitude: 0.1, seconds: 2 });
		const withGap = new Float32Array(tone.length * 2);
		withGap.set(tone, 0);
		const alone = measureIntegratedLoudness({ channels: [tone], sampleRate: RATE });
		const gapped = measureIntegratedLoudness({ channels: [withGap], sampleRate: RATE });
		// Without gating the 2 s of silence would halve the power (-3 dB). Blocks straddling the edge still count
		// under BS.1770 (they sit within 10 LU), which costs about a third of a dB here.
		expect(Math.abs(gapped - alone)).toBeLessThan(0.5);
	});
});

describe("normalise to the social target", () => {
	test("a quiet stereo mix is brought to -14 LUFS with peaks at or under -1.5 dBFS", () => {
		const channels = [sine({ amplitude: 0.05 }), sine({ amplitude: 0.05 })];
		const { measuredLufs, gainDb } = normalizeLoudness({ channels, sampleRate: RATE });
		expect(measuredLufs).toBeLessThan(-25);
		expect(gainDb).toBeGreaterThan(10);
		expect(Math.abs(measureIntegratedLoudness({ channels, sampleRate: RATE }) - -14)).toBeLessThan(0.3);
		expect(peak(channels)).toBeLessThanOrEqual(10 ** (-1.5 / 20) + 1e-6);
	});

	test("silence is left untouched", () => {
		const channels = [new Float32Array(RATE)];
		expect(normalizeLoudness({ channels, sampleRate: RATE }).gainDb).toBe(0);
		expect(peak(channels)).toBe(0);
	});
});

describe("look-ahead limiter", () => {
	test("a transient over the ceiling is held under it, and quiet material either side is barely touched", () => {
		const samples = sine({ amplitude: 0.2, seconds: 1 });
		samples[RATE / 2] = 1.5;
		limitPeaks({ channels: [samples], sampleRate: RATE, ceiling: 0.9 });
		expect(peak([samples])).toBeLessThanOrEqual(0.9 + 1e-6);
		// 0.3 s after the hit the release has recovered: the tone is back at (nearly) full level.
		const later = samples.slice(Math.round(RATE * 0.8), Math.round(RATE * 0.82));
		expect(peak([later])).toBeGreaterThan(0.19);
	});
});

describe("peaky material", () => {
	test("speech-like bursts with sharp transients still land within 0.3 LU of the target after limiting", () => {
		const left = new Float32Array(RATE * 6);
		for (let index = 0; index < left.length; index++) {
			const burst = Math.floor(index / (RATE * 0.25)) % 2 === 0 ? 1 : 0.15;
			left[index] = 0.04 * burst * Math.sin((2 * Math.PI * 220 * index) / RATE);
		}
		for (let hit = 0; hit < 6; hit++) left[Math.round(RATE * (hit + 0.5))] = 0.6;
		const channels = [left, Float32Array.from(left)];
		normalizeLoudness({ channels, sampleRate: RATE });
		expect(Math.abs(measureIntegratedLoudness({ channels, sampleRate: RATE }) - -14)).toBeLessThan(0.3);
		expect(peak(channels)).toBeLessThanOrEqual(10 ** (-1.5 / 20) + 1e-6);
	});
});
