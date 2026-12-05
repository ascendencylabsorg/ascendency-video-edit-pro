/**
 * Learns the steady-noise spectrum from a decoded clip.
 *
 * The quietest tenth of the frames is assumed to be noise only (room tone
 * between words, a fan under a pause), so averaging those frames gives the
 * power per bin that spectral subtraction should remove. Pure: no Web Audio.
 */
import { fftInPlace } from "./complex-fft";
import {
	DENOISE_FRAME,
	DENOISE_HOP,
	completeFrameCount,
	denoiseWindow,
} from "./stft";

/** Fraction of the quietest frames the profile is learned from. */
const QUIET_FRACTION = 0.1;

export function learnNoiseProfile({
	samples,
	sampleRate,
}: {
	samples: Float32Array;
	sampleRate: number;
}): Float64Array {
	if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
		throw new RangeError("sampleRate must be a finite number greater than 0");
	}

	const bins = DENOISE_FRAME / 2 + 1;
	const profile = new Float64Array(bins);

	const frameCount = completeFrameCount({
		length: samples.length,
		frameSize: DENOISE_FRAME,
		hop: DENOISE_HOP,
	});
	if (frameCount === 0) return profile;

	// First pass: rank frames by their RMS. Only the RMS is kept, so the
	// memory cost does not grow with the number of bins.
	const frameRms = new Float64Array(frameCount);
	for (let frame = 0; frame < frameCount; frame++) {
		const start = frame * DENOISE_HOP;
		let sumOfSquares = 0;
		for (let i = 0; i < DENOISE_FRAME; i++) {
			const sample = samples[start + i] as number;
			sumOfSquares += sample * sample;
		}
		frameRms[frame] = Math.sqrt(sumOfSquares / DENOISE_FRAME);
	}

	const order = Array.from({ length: frameCount }, (_, index) => index);
	order.sort((a, b) => (frameRms[a] as number) - (frameRms[b] as number));
	const quietFrames = Math.max(1, Math.round(frameCount * QUIET_FRACTION));

	// Second pass: transform just the quiet frames and average their power.
	const window = denoiseWindow({ size: DENOISE_FRAME });
	const re = new Float64Array(DENOISE_FRAME);
	const im = new Float64Array(DENOISE_FRAME);
	for (let pick = 0; pick < quietFrames; pick++) {
		const start = (order[pick] as number) * DENOISE_HOP;
		for (let i = 0; i < DENOISE_FRAME; i++) {
			re[i] = (samples[start + i] as number) * (window[i] as number);
			im[i] = 0;
		}
		fftInPlace({ re, im });
		for (let k = 0; k < bins; k++) {
			const real = re[k] as number;
			const imag = im[k] as number;
			profile[k] += real * real + imag * imag;
		}
	}

	for (let k = 0; k < bins; k++) {
		profile[k] = (profile[k] as number) / quietFrames;
	}
	return profile;
}
