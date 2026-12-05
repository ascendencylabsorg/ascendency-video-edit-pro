import { describe, expect, test } from "bun:test";
import { fftMagnitudes } from "@/audio-analysis/fft";
import { reduceHissInChannels } from "../reduce-hiss";

const SAMPLE_RATE = 48000;
const NOISE_SIGMA = 0.01;
const TONE_HZ = 1000;
const TONE_AMPLITUDE = 0.5;
const HISS_SECONDS = 1;
const TONE_SECONDS = 0.5;

/** The louder, longer bed and tone the denoiser is asked to clean up. */
const UNDER_TONE_SIGMA = 0.02;
const UNDER_TONE_AMPLITUDE = 0.3;

const sampleCount = (seconds: number): number =>
	Math.round(seconds * SAMPLE_RATE);

/** Seeded LCG, uniform in (0, 1). */
const nextUniform = (state: { value: number }): number => {
	state.value = (Math.imul(1664525, state.value) + 1013904223) >>> 0;
	return (state.value + 1) / 4294967297;
};

/** Seeded LCG Gaussian hiss (Box-Muller), no Math.random. */
const gaussianHiss = ({
	seconds,
	seed,
	sigma = NOISE_SIGMA,
}: {
	seconds: number;
	seed: number;
	sigma?: number;
}): Float32Array => {
	const samples = new Float32Array(sampleCount(seconds));
	const state = { value: seed >>> 0 };
	for (let i = 0; i < samples.length; i++) {
		const u1 = nextUniform(state);
		const u2 = nextUniform(state);
		samples[i] = sigma * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
	}
	return samples;
};

const tone = (seconds: number): Float32Array => {
	const samples = new Float32Array(sampleCount(seconds));
	for (let i = 0; i < samples.length; i++) {
		samples[i] =
			TONE_AMPLITUDE * Math.sin((2 * Math.PI * TONE_HZ * i) / SAMPLE_RATE);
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

/** 1 s hiss, 0.5 s of tone, then 1 s of hiss again. */
const buildChannel = ({ seed }: { seed: number }): Float32Array =>
	concat(
		gaussianHiss({ seconds: HISS_SECONDS, seed }),
		tone(TONE_SECONDS),
		gaussianHiss({ seconds: HISS_SECONDS, seed: seed + 977 }),
	);

/**
 * 1 s of hiss, then 2 s of a 1 kHz tone buried in the same hiss bed.
 *
 * The hiss bed is shared by every channel built from one `seed` (the "same
 * noise" a stereo pair actually picks up); `phase` shifts only the tone, so two
 * channels can differ while the one profile stays matched to both.
 */
const buildNoisyTone = ({
	seed,
	phase = 0,
}: {
	seed: number;
	phase?: number;
}): Float32Array => {
	const samples = gaussianHiss({
		seconds: 3,
		seed,
		sigma: UNDER_TONE_SIGMA,
	});
	const toneStart = sampleCount(1);
	for (let i = toneStart; i < samples.length; i++) {
		samples[i] =
			(samples[i] as number) +
			UNDER_TONE_AMPLITUDE *
				Math.sin(
					(2 * Math.PI * TONE_HZ * (i - toneStart)) / SAMPLE_RATE + phase,
				);
	}
	return samples;
};

const rms = ({
	samples,
	start,
	end,
}: {
	samples: Float32Array;
	start: number;
	end: number;
}): number => {
	let sum = 0;
	for (let i = start; i < end; i++) sum += samples[i] * samples[i];
	return Math.sqrt(sum / (end - start));
};

/** Analysis framing for the spectral measurements below. */
const ANALYSIS_FRAME = 2048;
const ANALYSIS_HOP = 512;
/** Bins within this distance of the tone are left out of the noise measure. */
const EXCLUDE_HZ = 200;

/** Periodic Hann, same one the measurement frames are windowed with. */
const analysisWindow = (): Float32Array => {
	const window = new Float32Array(ANALYSIS_FRAME);
	for (let i = 0; i < ANALYSIS_FRAME; i++) {
		window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / ANALYSIS_FRAME);
	}
	return window;
};

const WINDOW = analysisWindow();

/**
 * Mean power per frame summed over the bins more than `EXCLUDE_HZ` away from
 * the tone, for whole 2048-sample Hann frames inside [start, end). Measured
 * with `fftMagnitudes` so hiss is compared bin by bin rather than in the
 * time domain, where it hides under the tone.
 */
const noiseBandPower = ({
	samples,
	start,
	end,
}: {
	samples: Float32Array;
	start: number;
	end: number;
}): number => {
	const frame = new Float32Array(ANALYSIS_FRAME);
	let total = 0;
	let frames = 0;
	for (
		let offset = start;
		offset + ANALYSIS_FRAME <= end;
		offset += ANALYSIS_HOP
	) {
		for (let i = 0; i < ANALYSIS_FRAME; i++) {
			frame[i] = (samples[offset + i] as number) * (WINDOW[i] as number);
		}
		const magnitudes = fftMagnitudes(frame);
		for (let k = 0; k < magnitudes.length; k++) {
			const frequency = (k * SAMPLE_RATE) / ANALYSIS_FRAME;
			if (Math.abs(frequency - TONE_HZ) <= EXCLUDE_HZ) continue;
			const magnitude = magnitudes[k] as number;
			total += magnitude * magnitude;
		}
		frames++;
	}
	return total / frames;
};

/** Amplitude of the tone, measured by projecting onto its sine and cosine. */
const toneAmplitude = ({
	samples,
	start,
	end,
}: {
	samples: Float32Array;
	start: number;
	end: number;
}): number => {
	let cosine = 0;
	let sine = 0;
	const count = end - start;
	for (let i = start; i < end; i++) {
		const phase = (2 * Math.PI * TONE_HZ * i) / SAMPLE_RATE;
		const sample = samples[i] as number;
		cosine += sample * Math.cos(phase);
		sine += sample * Math.sin(phase);
	}
	return (2 / count) * Math.hypot(cosine, sine);
};

const toDb = ({ ratio }: { ratio: number }): number => 10 * Math.log10(ratio);

describe("reduceHissInChannels", () => {
	const toneStart = sampleCount(HISS_SECONDS);
	const toneEnd = toneStart + sampleCount(TONE_SECONDS);
	const tailStart = toneEnd + sampleCount(0.5);
	const tailEnd = toneEnd + sampleCount(HISS_SECONDS);

	test("quietens the hiss on both channels without denting the tone", () => {
		const channels = [buildChannel({ seed: 1 }), buildChannel({ seed: 42 })];
		const before = channels.map((channel) => Float32Array.from(channel));

		reduceHissInChannels({ channels, sampleRate: SAMPLE_RATE });

		for (let index = 0; index < channels.length; index++) {
			const channel = channels[index] as Float32Array;
			const original = before[index] as Float32Array;

			const hissBefore = rms({
				samples: original,
				start: tailStart,
				end: tailEnd,
			});
			const hissAfter = rms({
				samples: channel,
				start: tailStart,
				end: tailEnd,
			});
			expect(hissAfter).toBeLessThan(0.16 * hissBefore);

			// Spectral subtraction legitimately rewrites the tone region: it is
			// pulling hiss out from under the tone. So the tone must survive in
			// level rather than sample for sample.
			const middleStart = toneStart + sampleCount(0.05);
			const middleEnd = toneEnd - sampleCount(0.05);
			const amplitude = toneAmplitude({
				samples: channel,
				start: middleStart,
				end: middleEnd,
			});
			expect(
				Math.abs(20 * Math.log10(amplitude / TONE_AMPLITUDE)),
			).toBeLessThanOrEqual(1.5);
		}
	});

	test("applies the same gain to both channels when their input is identical", () => {
		const mono = buildNoisyTone({ seed: 33 });
		const left = Float32Array.from(mono);
		const right = Float32Array.from(mono);
		const snapshot = Float32Array.from(left);

		reduceHissInChannels({ channels: [left, right], sampleRate: SAMPLE_RATE });

		// One shared profile and one shared threshold: identical inputs cannot
		// drift apart, so the stereo image stays put.
		for (let i = 0; i < left.length; i++) {
			expect(
				Math.abs((left[i] as number) - (right[i] as number)),
			).toBeLessThanOrEqual(1e-6);
		}

		// ...and that equality is not the trivial "both untouched" kind.
		let maxDifference = 0;
		for (let i = 0; i < left.length; i++) {
			maxDifference = Math.max(
				maxDifference,
				Math.abs((left[i] as number) - (snapshot[i] as number)),
			);
		}
		expect(maxDifference).toBeGreaterThan(1e-3);
	});

	test("removes the hiss under a tone on both channels", () => {
		// Same hiss bed on both channels, tone in quadrature between them: a
		// stereo pair that differs sample for sample yet shares one profile.
		const channels = [
			buildNoisyTone({ seed: 21 }),
			buildNoisyTone({ seed: 21, phase: Math.PI / 2 }),
		];
		const before = channels.map((channel) => Float32Array.from(channel));

		reduceHissInChannels({ channels, sampleRate: SAMPLE_RATE });

		const start = sampleCount(1.1);
		const end = sampleCount(2.9);

		for (let index = 0; index < channels.length; index++) {
			const channel = channels[index] as Float32Array;
			const original = before[index] as Float32Array;

			const powerBefore = noiseBandPower({
				samples: original,
				start,
				end,
			});
			const powerAfter = noiseBandPower({ samples: channel, start, end });
			expect(toDb({ ratio: powerAfter / powerBefore })).toBeLessThanOrEqual(
				-8,
			);

			const amplitude = toneAmplitude({ samples: channel, start, end });
			expect(
				Math.abs(20 * Math.log10(amplitude / UNDER_TONE_AMPLITUDE)),
			).toBeLessThanOrEqual(1.5);
		}
	});

	test("modifies the arrays it is given, in place", () => {
		const left = buildChannel({ seed: 3 });
		const right = buildChannel({ seed: 4 });
		const channels = [left, right];
		const snapshot = Float32Array.from(left);

		reduceHissInChannels({ channels, sampleRate: SAMPLE_RATE });

		expect(channels[0]).toBe(left);
		expect(channels[1]).toBe(right);
		expect(left).not.toEqual(snapshot);
	});

	test("does nothing for an empty channel list", () => {
		expect(() =>
			reduceHissInChannels({ channels: [], sampleRate: SAMPLE_RATE }),
		).not.toThrow();
	});
});
