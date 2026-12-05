import { describe, expect, test } from "bun:test";
import { elementParamRegistry } from "@/params/registry";
import { denoisedCopy, shouldReduceClipNoise } from "../clip-noise";

const SAMPLE_RATE = 48_000;
const SECONDS = 1;
const CHANNEL_COUNT = 2;

const TONE_START = Math.round(0.4 * SAMPLE_RATE);
const TONE_END = Math.round(0.6 * SAMPLE_RATE);
const TONE_HZ = 440;
const TONE_AMPLITUDE = 0.5;
const NOISE_AMPLITUDE = 0.05;

interface FakeBuffer {
	numberOfChannels: number;
	length: number;
	sampleRate: number;
	getChannelData: (channel: number) => Float32Array;
}

const seededRandom = ({ seed }: { seed: number }): (() => number) => {
	let state = seed >>> 0;
	return () => {
		state = (Math.imul(1664525, state) + 1013904223) >>> 0;
		return state / 4294967296;
	};
};

/** Fake only the one method denoisedCopy needs; nothing touches a real AudioContext. */
const createFakeContext = (): BaseAudioContext => {
	const context = {
		// eslint-disable-next-line opencut/prefer-object-params -- mirrors the Web Audio createBuffer(channels, length, rate) signature.
		createBuffer: (
			numberOfChannels: number,
			length: number,
			sampleRate: number,
		): FakeBuffer => {
			const channels = Array.from(
				{ length: numberOfChannels },
				() => new Float32Array(length),
			);
			return {
				numberOfChannels,
				length,
				sampleRate,
				getChannelData: (channel: number) => channels[channel] as Float32Array,
			};
		},
	};
	// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- test fake implements only createBuffer, the one method denoisedCopy calls.
	return context as unknown as BaseAudioContext;
};

/** Steady seeded noise plus a 0.5-amplitude 440 Hz tone from 0.4 s to 0.6 s. */
const buildNoisyClip = (): FakeBuffer => {
	const channels = Array.from({ length: CHANNEL_COUNT }, (_, channel) => {
		const random = seededRandom({ seed: 17 + channel });
		const samples = new Float32Array(SAMPLE_RATE * SECONDS);
		for (let i = 0; i < samples.length; i++) {
			samples[i] = (random() * 2 - 1) * NOISE_AMPLITUDE;
		}
		for (let i = TONE_START; i < TONE_END; i++) {
			samples[i] =
				(samples[i] as number) +
				TONE_AMPLITUDE *
					Math.sin((2 * Math.PI * TONE_HZ * (i - TONE_START)) / SAMPLE_RATE);
		}
		return samples;
	});

	return {
		numberOfChannels: CHANNEL_COUNT,
		length: SAMPLE_RATE * SECONDS,
		sampleRate: SAMPLE_RATE,
		getChannelData: (channel: number) => channels[channel] as Float32Array,
	};
};

const rms = ({
	buffer,
	startSeconds,
	endSeconds,
}: {
	buffer: FakeBuffer;
	startSeconds: number;
	endSeconds: number;
}): number => {
	const start = Math.round(startSeconds * buffer.sampleRate);
	const end = Math.round(endSeconds * buffer.sampleRate);
	let sum = 0;
	let count = 0;
	for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
		const data = buffer.getChannelData(channel);
		for (let i = start; i < end; i++) {
			const sample = data[i] as number;
			sum += sample * sample;
			count++;
		}
	}
	return Math.sqrt(sum / count);
};

const db = ({ ratio }: { ratio: number }): number => 20 * Math.log10(ratio);

const maxDifference = ({
	a,
	b,
}: {
	a: Float32Array;
	b: Float32Array;
}): number => {
	let max = 0;
	for (let i = 0; i < a.length; i++) {
		max = Math.max(max, Math.abs((a[i] as number) - (b[i] as number)));
	}
	return max;
};

describe("shouldReduceClipNoise", () => {
	test("is true only for a literal true value", () => {
		expect(shouldReduceClipNoise({ params: { reduceNoise: true } })).toBe(true);
		expect(shouldReduceClipNoise({ params: {} })).toBe(false);
		expect(shouldReduceClipNoise({ params: { reduceNoise: "true" } })).toBe(
			false,
		);
		expect(shouldReduceClipNoise({ params: { reduceNoise: 1 } })).toBe(false);
	});
});

describe("denoisedCopy", () => {
	test("quietens hiss, keeps the tone and never touches the source", () => {
		const buffer = buildNoisyClip();
		const sourceBefore = Array.from({ length: CHANNEL_COUNT }, (_, channel) =>
			Float32Array.from(buffer.getChannelData(channel)),
		);

		// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the fake context returns FakeBuffer objects.
		const copy = denoisedCopy({
			context: createFakeContext(),
			// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- FakeBuffer has the fields denoisedCopy reads.
			buffer: buffer as unknown as AudioBuffer,
		}) as unknown as FakeBuffer;

		const sourceHissRms = rms({
			buffer,
			startSeconds: 0,
			endSeconds: 0.3,
		});
		const copyHissRms = rms({ buffer: copy, startSeconds: 0, endSeconds: 0.3 });
		expect(db({ ratio: copyHissRms / sourceHissRms })).toBeLessThanOrEqual(-6);

		const sourceToneRms = rms({
			buffer,
			startSeconds: 0.45,
			endSeconds: 0.55,
		});
		const copyToneRms = rms({
			buffer: copy,
			startSeconds: 0.45,
			endSeconds: 0.55,
		});
		expect(
			Math.abs(db({ ratio: copyToneRms / sourceToneRms })),
		).toBeLessThanOrEqual(3);

		for (let channel = 0; channel < CHANNEL_COUNT; channel++) {
			expect(
				maxDifference({
					a: buffer.getChannelData(channel),
					b: sourceBefore[channel] as Float32Array,
				}),
			).toBe(0);
		}
	});
});

describe("audio param registry", () => {
	test("exposes reduceNoise as an off-by-default boolean", () => {
		const reduceNoise = elementParamRegistry
			.get("audio")
			.find((param) => param.key === "reduceNoise");

		expect(reduceNoise).toBeDefined();
		expect(reduceNoise?.label).toBe("Reduce noise");
		expect(reduceNoise?.type).toBe("boolean");
		expect(reduceNoise?.default).toBe(false);
	});
});
