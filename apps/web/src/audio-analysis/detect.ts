/* eslint-disable opencut/prefer-object-params -- the signal-processing API is positional by design. */
/**
 * Beat detection over mono float samples. Pure: no Web Audio, no workers.
 */
import { trackBeats } from "./beats";
import { FRAME_SIZE, onsetEnvelope } from "./onset";
import { estimateTempo } from "./tempo";

export interface BeatAnalysis {
	bpm: number;
	confidence: number;
	beats: number[];
}

const roundTo = (value: number, decimals: number): number => {
	const factor = 10 ** decimals;
	return Math.round(value * factor) / factor;
};

const maxOf = (values: Float32Array): number => {
	let max = 0;
	for (let i = 0; i < values.length; i++) {
		const value = values[i] as number;
		if (value > max) max = value;
	}
	return max;
};

export function detectBeats(
	samples: Float32Array,
	sampleRate: number,
): BeatAnalysis {
	if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
		throw new RangeError("sampleRate must be a positive number");
	}

	const silent: BeatAnalysis = { bpm: 0, confidence: 0, beats: [] };
	if (samples.length < FRAME_SIZE) return silent;

	const { envelope, hopSeconds } = onsetEnvelope(samples, sampleRate);
	if (maxOf(envelope) === 0) return silent;

	const { bpm, confidence } = estimateTempo(envelope, hopSeconds);
	if (bpm <= 0) return { bpm: 0, confidence, beats: [] };

	const beats = trackBeats(envelope, hopSeconds, bpm).map((time) =>
		roundTo(time, 3),
	);
	return { bpm, confidence, beats };
}

export function mixToMono(channels: Float32Array[]): Float32Array {
	if (channels.length === 0) return new Float32Array(0);

	let shortest = Number.POSITIVE_INFINITY;
	for (const channel of channels) {
		if (channel.length < shortest) shortest = channel.length;
	}

	const mono = new Float32Array(shortest);
	for (let i = 0; i < shortest; i++) {
		let sum = 0;
		for (const channel of channels) sum += channel[i] as number;
		mono[i] = sum / channels.length;
	}
	return mono;
}
