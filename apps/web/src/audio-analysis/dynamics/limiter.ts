/**
 * A lookahead peak limiter over decoded samples.
 *
 * For every frame the required gain comes from the loudest sample in the next
 * lookahead window, so the reduction is already in place when a transient
 * arrives. The window stays on the input timeline: nothing is delayed and the
 * output keeps the input's length and alignment. The same gain is applied to
 * every channel so a stereo image does not wander.
 *
 * This is the last stage of the "Enhance voice" chain (denoise -> compressor
 * -> limiter). Pure: no Web Audio, no store, no dependencies.
 */

export interface LimiterOptions {
	ceilingDb: number;
	lookaheadSeconds: number;
	releaseSeconds: number;
}

export const LIMITER_DEFAULTS = {
	ceilingDb: -1,
	lookaheadSeconds: 0.005,
	releaseSeconds: 0.05,
};

/** Lowest ceiling the limiter accepts, in dBFS. */
const MIN_CEILING_DB = -24;

/** Longest lookahead the limiter accepts, in seconds. */
const MAX_LOOKAHEAD_SECONDS = 0.05;

/**
 * Applies the limiter to a copy of `channels`.
 *
 * The guarantee is absolute: no output sample exceeds the ceiling. The gain is
 * derived from a window that includes the sample it is applied to, so it is
 * already low enough; the final clamp only removes the last float rounding on
 * the release ramp, where `gain * |sample|` can land a hair over the ceiling.
 */
export function limit({
	channels,
	sampleRate,
	options = {},
}: {
	channels: Float32Array[];
	sampleRate: number;
	options?: Partial<LimiterOptions>;
}): Float32Array[] {
	if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
		throw new RangeError("sampleRate must be a finite number greater than 0");
	}

	const ceilingDb = options.ceilingDb ?? LIMITER_DEFAULTS.ceilingDb;
	const lookaheadSeconds =
		options.lookaheadSeconds ?? LIMITER_DEFAULTS.lookaheadSeconds;
	const releaseSeconds =
		options.releaseSeconds ?? LIMITER_DEFAULTS.releaseSeconds;

	if (
		!Number.isFinite(ceilingDb) ||
		ceilingDb < MIN_CEILING_DB ||
		ceilingDb > 0
	) {
		throw new RangeError(
			`ceilingDb must be a finite number between ${MIN_CEILING_DB} and 0`,
		);
	}
	if (
		!Number.isFinite(lookaheadSeconds) ||
		lookaheadSeconds < 0 ||
		lookaheadSeconds > MAX_LOOKAHEAD_SECONDS
	) {
		throw new RangeError(
			`lookaheadSeconds must be a finite number between 0 and ${MAX_LOOKAHEAD_SECONDS}`,
		);
	}
	if (!Number.isFinite(releaseSeconds) || releaseSeconds < 0) {
		throw new RangeError(
			"releaseSeconds must be a finite, non-negative number",
		);
	}

	if (channels.length === 0) return [];

	const length = (channels[0] as Float32Array).length;
	for (const channel of channels) {
		if (channel.length !== length) {
			throw new RangeError("channels must all be the same length");
		}
	}

	const outputs = channels.map(() => new Float32Array(length));
	if (length === 0) return outputs;

	const ceiling = 10 ** (ceilingDb / 20);
	const windowLength = Math.max(1, Math.round(lookaheadSeconds * sampleRate));
	const releaseCoefficient = Math.exp(-1 / (releaseSeconds * sampleRate));

	const framePeak = ({ index }: { index: number }): number => {
		let peak = 0;
		for (const channel of channels) {
			const magnitude = Math.abs(channel[index] as number);
			if (magnitude > peak) peak = magnitude;
		}
		return peak;
	};

	// Sliding-window maximum as a monotonic deque: each frame enters and leaves
	// once, so the scan is O(n), and the deque only ever holds one window's
	// worth of frames, so it stays O(window) in memory. The extra slot absorbs
	// the frame that is pushed before the oldest one is dropped.
	const capacity = windowLength + 2;
	const dequeValues = new Float64Array(capacity);
	const dequeIndices = new Int32Array(capacity);
	let dequeStart = 0;
	let dequeSize = 0;

	const push = ({ index, value }: { index: number; value: number }): void => {
		while (dequeSize > 0) {
			const back = (dequeStart + dequeSize - 1) % capacity;
			if ((dequeValues[back] as number) > value) break;
			dequeSize--;
		}
		const slot = (dequeStart + dequeSize) % capacity;
		dequeValues[slot] = value;
		dequeIndices[slot] = index;
		dequeSize++;
	};

	const dropExpired = ({ index }: { index: number }): void => {
		while (dequeSize > 0 && (dequeIndices[dequeStart] as number) < index) {
			dequeStart = (dequeStart + 1) % capacity;
			dequeSize--;
		}
	};

	for (let i = 0; i < Math.min(windowLength, length); i++) {
		push({ index: i, value: framePeak({ index: i }) });
	}

	let gain = 1;

	for (let i = 0; i < length; i++) {
		dropExpired({ index: i });

		const windowPeak = dequeValues[dequeStart] as number;
		const required = windowPeak > 0 ? Math.min(1, ceiling / windowPeak) : 1;

		// Instant attack, one-pole release: a peak is caught without waiting for
		// a ramp, then the gain eases back up.
		gain =
			required < gain
				? required
				: releaseCoefficient * gain + (1 - releaseCoefficient) * required;

		for (let channel = 0; channel < channels.length; channel++) {
			const sample = (channels[channel] as Float32Array)[i] as number;
			const limited = sample * gain;
			(outputs[channel] as Float32Array)[i] = Math.min(
				ceiling,
				Math.max(-ceiling, limited),
			);
		}

		const entering = i + windowLength;
		if (entering < length) {
			push({ index: entering, value: framePeak({ index: entering }) });
		}
	}

	return outputs;
}
