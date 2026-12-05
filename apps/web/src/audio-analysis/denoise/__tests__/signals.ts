/**
 * Deterministic signal generators and measurements for the denoise tests.
 * Seeded LCG only: no Math.random, so results are reproducible.
 */
import { DENOISE_FRAME, DENOISE_HOP, denoiseWindow, fftInPlace } from "..";

export const SAMPLE_RATE = 48_000;

export function seededRandom({ seed }: { seed: number }): () => number {
	let state = seed >>> 0;
	return () => {
		state = (Math.imul(1664525, state) + 1013904223) >>> 0;
		return state / 4294967296;
	};
}

/** Unit-variance Gaussian noise scaled by `sigma`. */
export function gaussianNoise({
	seconds,
	sigma,
	seed,
}: {
	seconds: number;
	sigma: number;
	seed: number;
}): Float32Array {
	const samples = new Float32Array(Math.round(seconds * SAMPLE_RATE));
	const random = seededRandom({ seed });
	for (let i = 0; i < samples.length; i += 2) {
		const u = Math.max(random(), 1e-12);
		const v = random();
		const radius = sigma * Math.sqrt(-2 * Math.log(u));
		samples[i] = radius * Math.cos(2 * Math.PI * v);
		if (i + 1 < samples.length) {
			samples[i + 1] = radius * Math.sin(2 * Math.PI * v);
		}
	}
	return samples;
}

export function tone({
	seconds,
	frequency,
	amplitude,
}: {
	seconds: number;
	frequency: number;
	amplitude: number;
}): Float32Array {
	const samples = new Float32Array(Math.round(seconds * SAMPLE_RATE));
	for (let i = 0; i < samples.length; i++) {
		samples[i] =
			amplitude * Math.sin((2 * Math.PI * frequency * i) / SAMPLE_RATE);
	}
	return samples;
}

export const secondsToSamples = ({ seconds }: { seconds: number }): number =>
	Math.round(seconds * SAMPLE_RATE);

export function rms({
	samples,
	start,
	end,
}: {
	samples: Float32Array;
	start: number;
	end: number;
}): number {
	let sum = 0;
	for (let i = start; i < end; i++) {
		const sample = samples[i] as number;
		sum += sample * sample;
	}
	return Math.sqrt(sum / (end - start));
}

/**
 * Mean power per bin, summed over the bins more than `excludeHz` away from
 * `toneHz`, for whole frames inside [start, end). Frames use the same window
 * as the denoiser so the comparison is apples to apples.
 */
export function bandPower({
	samples,
	start,
	end,
	toneHz,
	excludeHz,
}: {
	samples: Float32Array;
	start: number;
	end: number;
	toneHz: number;
	excludeHz: number;
}): number {
	const window = denoiseWindow({ size: DENOISE_FRAME });
	const re = new Float64Array(DENOISE_FRAME);
	const im = new Float64Array(DENOISE_FRAME);
	let total = 0;
	let frames = 0;
	for (
		let offset = start;
		offset + DENOISE_FRAME <= end;
		offset += DENOISE_HOP
	) {
		for (let i = 0; i < DENOISE_FRAME; i++) {
			re[i] = (samples[offset + i] as number) * (window[i] as number);
			im[i] = 0;
		}
		fftInPlace({ re, im });
		for (let k = 0; k <= DENOISE_FRAME / 2; k++) {
			const frequency = (k * SAMPLE_RATE) / DENOISE_FRAME;
			if (Math.abs(frequency - toneHz) <= excludeHz) continue;
			const real = re[k] as number;
			const imag = im[k] as number;
			total += real * real + imag * imag;
		}
		frames++;
	}
	return total / frames;
}

/** Amplitude of the `frequency` component over a whole number of cycles. */
export function toneAmplitude({
	samples,
	start,
	end,
	frequency,
}: {
	samples: Float32Array;
	start: number;
	end: number;
	frequency: number;
}): number {
	let cosine = 0;
	let sine = 0;
	const count = end - start;
	for (let i = start; i < end; i++) {
		const phase = (2 * Math.PI * frequency * (i - start)) / SAMPLE_RATE;
		const sample = samples[i] as number;
		cosine += sample * Math.cos(phase);
		sine += sample * Math.sin(phase);
	}
	return (2 / count) * Math.hypot(cosine, sine);
}

/**
 * Mean |X|^2 per bin over the frames inside [start, end). Windowed with the
 * same sqrt-Hann analysis window the profile itself is measured through, so
 * the two are directly comparable.
 */
export function meanFramePower({
	samples,
	start,
	end,
}: {
	samples: Float32Array;
	start: number;
	end: number;
}): Float64Array {
	const bins = DENOISE_FRAME / 2 + 1;
	const power = new Float64Array(bins);
	const window = denoiseWindow({ size: DENOISE_FRAME });
	const re = new Float64Array(DENOISE_FRAME);
	const im = new Float64Array(DENOISE_FRAME);
	let frames = 0;
	for (
		let offset = start;
		offset + DENOISE_FRAME <= end;
		offset += DENOISE_HOP
	) {
		for (let i = 0; i < DENOISE_FRAME; i++) {
			re[i] = (samples[offset + i] as number) * (window[i] as number);
			im[i] = 0;
		}
		fftInPlace({ re, im });
		for (let k = 0; k < bins; k++) {
			const real = re[k] as number;
			const imag = im[k] as number;
			power[k] += real * real + imag * imag;
		}
		frames++;
	}
	for (let k = 0; k < bins; k++) power[k] = (power[k] as number) / frames;
	return power;
}

export function mean({ values }: { values: Float64Array }): number {
	let total = 0;
	for (const value of values) total += value;
	return total / values.length;
}

export function maxDifference({
	a,
	b,
}: {
	a: Float32Array;
	b: Float32Array;
}): number {
	let max = 0;
	for (let i = 0; i < a.length; i++) {
		max = Math.max(max, Math.abs((a[i] as number) - (b[i] as number)));
	}
	return max;
}
