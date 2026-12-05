/**
 * Spectral subtraction: removes steady broadband noise under speech.
 *
 * The gate mutes the gaps between words; this removes the hiss that continues
 * *during* them. Each frame's power spectrum is compared against a learned
 * noise profile, bins close to the profile are pulled down towards a gain
 * floor, and the gain is smoothed across frames per bin so isolated bins do
 * not flicker (the "musical noise" artefact). Pure: no Web Audio, no store.
 */
import { fftInPlace } from "./complex-fft";
import { learnNoiseProfile } from "./profile";
import { DENOISE_FRAME, DENOISE_HOP, denoiseWindow, windowSum } from "./stft";

export const DENOISE_DEFAULTS = {
	reductionDb: -12,
	oversubtraction: 2,
	smoothing: 0.6,
} as const;

/**
 * Callers override any subset of the defaults with their own numbers. Written
 * as a mapped type so the `as const` literals above do not narrow the options
 * down to the default values themselves.
 */
export type DenoiseOptions = {
	[Key in keyof typeof DENOISE_DEFAULTS]?: number;
};

/** Keeps the profile/power ratio finite in digital silence. */
const MIN_POWER = 1e-20;

const BINS = DENOISE_FRAME / 2 + 1;

const resolveOptions = ({
	reductionDb,
	oversubtraction,
	smoothing,
}: DenoiseOptions) => ({
	reductionDb: reductionDb ?? DENOISE_DEFAULTS.reductionDb,
	oversubtraction: oversubtraction ?? DENOISE_DEFAULTS.oversubtraction,
	smoothing: smoothing ?? DENOISE_DEFAULTS.smoothing,
});

export function spectralDenoise({
	samples,
	sampleRate,
	profile,
	options = {},
}: {
	samples: Float32Array;
	sampleRate: number;
	profile?: Float64Array;
	options?: DenoiseOptions;
}): Float32Array {
	if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
		throw new RangeError("sampleRate must be a finite number greater than 0");
	}

	const { reductionDb, oversubtraction, smoothing } = resolveOptions(options);

	if (!Number.isFinite(reductionDb) || reductionDb < -60 || reductionDb > 0) {
		throw new RangeError("reductionDb must be a finite number in -60..0");
	}
	if (
		!Number.isFinite(oversubtraction) ||
		oversubtraction < 1 ||
		oversubtraction > 4
	) {
		throw new RangeError("oversubtraction must be a finite number in 1..4");
	}
	if (!Number.isFinite(smoothing) || smoothing < 0 || smoothing > 0.99) {
		throw new RangeError("smoothing must be a finite number in 0..0.99");
	}
	if (profile !== undefined && profile.length !== BINS) {
		throw new RangeError(
			`profile must have ${BINS} bins for a ${DENOISE_FRAME}-sample frame`,
		);
	}

	const result = new Float32Array(samples.length);
	if (samples.length === 0) return result;

	const noiseProfile = profile ?? learnNoiseProfile({ samples, sampleRate });

	const window = denoiseWindow({ size: DENOISE_FRAME });
	const normalisation = windowSum({ size: DENOISE_FRAME, hop: DENOISE_HOP });
	const floorGain = 10 ** (reductionDb / 20);

	// Zero-pad a whole frame at both ends so every input sample sits inside
	// four overlapping frames; the output is cropped back afterwards.
	const paddedLength = samples.length + 2 * DENOISE_FRAME;
	const padded = new Float64Array(paddedLength);
	const frameCount = Math.ceil(paddedLength / DENOISE_HOP);
	// Only the middle of the padded buffer holds real audio.
	const realEnd = samples.length + DENOISE_FRAME;

	const re = new Float64Array(DENOISE_FRAME);
	const im = new Float64Array(DENOISE_FRAME);
	const previousGain = new Float64Array(BINS).fill(1);

	for (let frame = 0; frame < frameCount; frame++) {
		const start = frame * DENOISE_HOP;
		for (let i = 0; i < DENOISE_FRAME; i++) {
			const index = start + i;
			const sample =
				index >= DENOISE_FRAME && index < realEnd
					? (samples[index - DENOISE_FRAME] as number)
					: 0;
			re[i] = sample * (window[i] as number);
			im[i] = 0;
		}
		fftInPlace({ re, im });

		for (let k = 0; k < BINS; k++) {
			const real = re[k] as number;
			const imag = im[k] as number;
			const power = real * real + imag * imag;
			const ratio =
				(oversubtraction * (noiseProfile[k] as number)) /
				Math.max(power, MIN_POWER);
			const gainNow = Math.max(floorGain, Math.sqrt(Math.max(0, 1 - ratio)));

			// Smooth the gain across frames per bin (one-pole), then apply the
			// smoothed value to THIS frame. Smoothing removes the frame-to-frame
			// flicker ("musical noise"); applying the previous frame's value
			// instead would delay every gain change by one hop and soften the
			// first syllable after a pause.
			const applied =
				smoothing * (previousGain[k] as number) + (1 - smoothing) * gainNow;
			previousGain[k] = applied;

			re[k] = real * applied;
			im[k] = imag * applied;
			// Mirror bin: keeps the spectrum Hermitian so the inverse is real.
			if (k > 0 && k < DENOISE_FRAME / 2) {
				const mirror = DENOISE_FRAME - k;
				re[mirror] = (re[mirror] as number) * applied;
				im[mirror] = (im[mirror] as number) * applied;
			}
		}

		fftInPlace({ re, im, inverse: true });

		for (let i = 0; i < DENOISE_FRAME; i++) {
			const index = start + i;
			if (index >= paddedLength) break;
			padded[index] += (re[i] as number) * (window[i] as number);
		}
	}

	for (let i = 0; i < samples.length; i++) {
		result[i] = (padded[i + DENOISE_FRAME] as number) / normalisation;
	}
	return result;
}
