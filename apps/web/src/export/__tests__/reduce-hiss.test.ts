import { describe, expect, test } from "bun:test";
import { reduceHissInChannels } from "../reduce-hiss";

const SAMPLE_RATE = 48000;
const NOISE_SIGMA = 0.01;
const TONE_HZ = 1000;
const TONE_AMPLITUDE = 0.5;
const HISS_SECONDS = 1;
const TONE_SECONDS = 0.5;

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
}: {
	seconds: number;
	seed: number;
}): Float32Array => {
	const samples = new Float32Array(sampleCount(seconds));
	const state = { value: seed >>> 0 };
	for (let i = 0; i < samples.length; i++) {
		const u1 = nextUniform(state);
		const u2 = nextUniform(state);
		samples[i] =
			NOISE_SIGMA * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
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

describe("reduceHissInChannels", () => {
	const toneStart = sampleCount(HISS_SECONDS);
	const toneEnd = toneStart + sampleCount(TONE_SECONDS);
	const tailStart = toneEnd + sampleCount(0.5);
	const tailEnd = toneEnd + sampleCount(HISS_SECONDS);

	test("quietens the hiss on both channels without touching the tone", () => {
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

			const middleStart = toneStart + sampleCount(0.05);
			const middleEnd = toneEnd - sampleCount(0.05);
			for (let i = middleStart; i < middleEnd; i++) {
				expect(
					Math.abs((channel[i] as number) - (original[i] as number)),
				).toBeLessThan(1e-6);
			}
		}
	});

	test("applies the same gain to both channels", () => {
		const left = buildChannel({ seed: 7 });
		const right = buildChannel({ seed: 1234 });
		const beforeLeft = Float32Array.from(left);
		const beforeRight = Float32Array.from(right);

		reduceHissInChannels({ channels: [left, right], sampleRate: SAMPLE_RATE });

		// Once the gate has settled closed on the trailing hiss there are no ramp
		// edges, so each channel's gain must match sample for sample.
		for (let i = tailStart; i < tailEnd; i++) {
			const inLeft = beforeLeft[i] as number;
			const inRight = beforeRight[i] as number;
			if (inLeft === 0 || inRight === 0) continue;
			const gainLeft = (left[i] as number) / inLeft;
			const gainRight = (right[i] as number) / inRight;
			expect(Math.abs(gainLeft - gainRight)).toBeLessThan(1e-6);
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
