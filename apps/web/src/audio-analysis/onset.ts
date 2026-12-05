/* eslint-disable opencut/prefer-object-params -- the signal-processing API is positional by design. */
/**
 * Spectral-flux onset strength envelope.
 *
 * The envelope is a pure function of the samples: no Web Audio, no workers.
 *
 * Convention: the envelope holds exactly one value per analysis frame, at the
 * frame's own index, and frame i is centred on sample i * HOP_SIZE. A beat
 * therefore sits at time `frame * hopSeconds` with no extra offset, and the
 * synthetic click track in the tests aligns to that convention.
 */
import { fftMagnitudes } from "./fft";

export const FRAME_SIZE = 2048;
export const HOP_SIZE = 512;

const LOCAL_MEAN_RADIUS = 8;
const FRAME_CENTRE = FRAME_SIZE / 2;

export interface OnsetEnvelope {
	envelope: Float32Array;
	hopSeconds: number;
}

const buildHannWindow = (): Float32Array => {
	const window = new Float32Array(FRAME_SIZE);
	for (let n = 0; n < FRAME_SIZE; n++) {
		window[n] = 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / (FRAME_SIZE - 1));
	}
	return window;
};

const hannWindow = buildHannWindow();

export function onsetEnvelope(
	samples: Float32Array,
	sampleRate: number,
): OnsetEnvelope {
	const hopSeconds = HOP_SIZE / sampleRate;
	// Centred frames (zeros past either edge), so the last frame sits on the
	// final hop position rather than a whole window before the end.
	const frames =
		samples.length < FRAME_SIZE ? 0 : 1 + Math.floor(samples.length / HOP_SIZE);

	if (frames === 0) {
		return { envelope: new Float32Array(0), hopSeconds };
	}

	const frame = new Float32Array(FRAME_SIZE);
	const flux = new Float32Array(frames);
	let previous: Float32Array | null = null;

	for (let i = 0; i < frames; i++) {
		// Centre the window on this frame's hop-grid position so that envelope
		// index i and time i * hopSeconds name the same instant. Samples
		// outside the buffer contribute silence.
		const start = i * HOP_SIZE - FRAME_CENTRE;
		for (let n = 0; n < FRAME_SIZE; n++) {
			const index = start + n;
			const sample =
				index >= 0 && index < samples.length ? (samples[index] as number) : 0;
			frame[n] = sample * (hannWindow[n] as number);
		}
		const magnitudes = fftMagnitudes(frame);
		const compressed = new Float32Array(magnitudes.length);
		for (let k = 0; k < magnitudes.length; k++) {
			compressed[k] = Math.log1p(1000 * (magnitudes[k] as number));
		}

		if (previous === null) {
			flux[i] = 0;
		} else {
			let sum = 0;
			for (let k = 0; k < compressed.length; k++) {
				const delta = (compressed[k] as number) - (previous[k] as number);
				if (delta > 0) sum += delta;
			}
			flux[i] = sum;
		}
		previous = compressed;
	}

	// Local mean removal over a clipped +-LOCAL_MEAN_RADIUS window.
	const peaks = new Float32Array(frames);
	let max = 0;
	for (let i = 0; i < frames; i++) {
		const from = Math.max(0, i - LOCAL_MEAN_RADIUS);
		const to = Math.min(frames - 1, i + LOCAL_MEAN_RADIUS);
		let sum = 0;
		for (let k = from; k <= to; k++) sum += flux[k] as number;
		const mean = sum / (to - from + 1);
		const value = Math.max(0, (flux[i] as number) - mean);
		peaks[i] = value;
		if (value > max) max = value;
	}

	// One slot per frame: the normalised flux stays at its own index.
	const envelope = new Float32Array(frames);
	if (max === 0) {
		return { envelope, hopSeconds };
	}

	for (let i = 0; i < frames; i++) {
		envelope[i] = (peaks[i] as number) / max;
	}
	return { envelope, hopSeconds };
}
