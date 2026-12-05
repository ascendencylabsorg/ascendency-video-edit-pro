/* eslint-disable opencut/prefer-object-params -- generator helpers mirror the positional test API. */
/**
 * Deterministic signal generators for beat-detection tests.
 * Not re-exported from the package index.
 */

interface ClickTrackOptions {
	bpm: number;
	seconds: number;
	sampleRate: number;
	offset?: number;
}

const BURST_SECONDS = 0.01;
const CLICK_HZ = 1000;
const DECAY_SECONDS = 0.002;

export function clickTrack({
	bpm,
	seconds,
	sampleRate,
	offset = 0,
}: ClickTrackOptions): Float32Array {
	const length = Math.max(0, Math.round(seconds * sampleRate));
	const samples = new Float32Array(length);
	if (bpm <= 0 || length === 0) return samples;

	const burstSamples = Math.round(BURST_SECONDS * sampleRate);
	const intervalSeconds = 60 / bpm;

	for (let k = 0; ; k++) {
		const startTime = offset + k * intervalSeconds;
		if (startTime >= seconds) break;
		const start = Math.round(startTime * sampleRate);
		for (let n = 0; n < burstSamples; n++) {
			const index = start + n;
			if (index < 0 || index >= length) continue;
			const t = n / sampleRate;
			samples[index] =
				Math.sin(2 * Math.PI * CLICK_HZ * t) * Math.exp(-t / DECAY_SECONDS);
		}
	}
	return samples;
}

export function whiteNoise(
	seconds: number,
	sampleRate: number,
	seed: number,
): Float32Array {
	const length = Math.max(0, Math.round(seconds * sampleRate));
	const samples = new Float32Array(length);
	let state = seed >>> 0;
	for (let i = 0; i < length; i++) {
		state = (Math.imul(1664525, state) + 1013904223) >>> 0;
		samples[i] = (state / 4294967296) * 2 - 1;
	}
	return samples;
}
