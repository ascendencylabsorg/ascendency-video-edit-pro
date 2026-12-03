/**
 * Export loudness: measure integrated loudness (ITU-R BS.1770-4, K-weighted, gated) and bring the mix to a delivery
 * target with a look-ahead peak limiter. Social platforms (Instagram, TikTok, YouTube) play back around -14 LUFS; a
 * quieter export sounds weak next to everything else in the feed, a louder one gets turned down and squashed.
 *
 * Before this existed the editor only limited peaks, so a talking-head export came out wherever the source sat
 * (-21 LUFS on the NAD+ edit, 3 Dec 2026).
 */

export const SOCIAL_LOUDNESS_TARGET_LUFS = -14;
// Sample-peak ceiling. Lossy encoding (AAC) overshoots by a few tenths of a dB, so -1.5 here keeps the delivered
// file's true peak under -1 dBTP (measured: -1 here gave -0.8 dBTP after encode).
export const PEAK_CEILING_DBFS = -1.5;
const NORMALIZE_PASSES = 3;
const NORMALIZE_TOLERANCE_LU = 0.2;

const BLOCK_SECONDS = 0.4;
const BLOCK_STEP_SECONDS = 0.1;
const ABSOLUTE_GATE_LUFS = -70;
const RELATIVE_GATE_LU = -10;
const LOUDNESS_OFFSET = -0.691;
const MAX_GAIN_DB = 24;
const LIMITER_LOOKAHEAD_SECONDS = 0.005;
const LIMITER_RELEASE_SECONDS = 0.08;

interface Biquad {
	b0: number;
	b1: number;
	b2: number;
	a1: number;
	a2: number;
}

// K-weighting stages derived for any sample rate by bilinear transform, as libebur128 does; at 48 kHz they reproduce
// the coefficients tabulated in ITU-R BS.1770-4.

/** Stage 1, high shelf (+4 dB above ~1.7 kHz): the acoustic effect of the head. */
function highShelf({ sampleRate }: { sampleRate: number }): Biquad {
	const frequency = 1681.974450955533;
	const gainDb = 3.999843853973347;
	const q = 0.7071752369554196;
	const k = Math.tan((Math.PI * frequency) / sampleRate);
	const vh = 10 ** (gainDb / 20);
	const vb = vh ** 0.4996667741545416;
	const a0 = 1 + k / q + k * k;
	return {
		b0: (vh + (vb * k) / q + k * k) / a0,
		b1: (2 * (k * k - vh)) / a0,
		b2: (vh - (vb * k) / q + k * k) / a0,
		a1: (2 * (k * k - 1)) / a0,
		a2: (1 - k / q + k * k) / a0,
	};
}

/** Stage 2, high pass (~38 Hz): the revised low-frequency B-curve. */
function highPass({ sampleRate }: { sampleRate: number }): Biquad {
	const frequency = 38.13547087602444;
	const q = 0.5003270373238773;
	const k = Math.tan((Math.PI * frequency) / sampleRate);
	const a0 = 1 + k / q + k * k;
	return { b0: 1, b1: -2, b2: 1, a1: (2 * (k * k - 1)) / a0, a2: (1 - k / q + k * k) / a0 };
}

function filter({ samples, coefficients }: { samples: Float32Array; coefficients: Biquad }): Float64Array {
	const { b0, b1, b2, a1, a2 } = coefficients;
	const output = new Float64Array(samples.length);
	let x1 = 0;
	let x2 = 0;
	let y1 = 0;
	let y2 = 0;
	for (let index = 0; index < samples.length; index++) {
		const x = samples[index];
		const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
		output[index] = y;
		x2 = x1;
		x1 = x;
		y2 = y1;
		y1 = y;
	}
	return output;
}

function kWeight({ samples, sampleRate }: { samples: Float32Array; sampleRate: number }): Float64Array {
	const shelved = filter({ samples, coefficients: highShelf({ sampleRate }) });
	return filter({ samples: Float32Array.from(shelved), coefficients: highPass({ sampleRate }) });
}

/** Integrated loudness in LUFS of one to two channels (left/right weight 1.0). -Infinity for silence. */
export function measureIntegratedLoudness({
	channels,
	sampleRate,
}: {
	channels: Float32Array[];
	sampleRate: number;
}): number {
	if (channels.length === 0 || !(sampleRate > 0)) return Number.NEGATIVE_INFINITY;
	const length = channels[0].length;
	const blockLength = Math.round(BLOCK_SECONDS * sampleRate);
	const step = Math.round(BLOCK_STEP_SECONDS * sampleRate);
	if (length < blockLength) return Number.NEGATIVE_INFINITY;

	const weighted = channels.map((samples) => kWeight({ samples, sampleRate }));
	const blockPowers: number[] = [];
	for (let start = 0; start + blockLength <= length; start += step) {
		let power = 0;
		for (const channel of weighted) {
			let sum = 0;
			for (let index = start; index < start + blockLength; index++) sum += channel[index] * channel[index];
			power += sum / blockLength;
		}
		blockPowers.push(power);
	}

	const toLufs = (power: number) => LOUDNESS_OFFSET + 10 * Math.log10(power);
	const absolute = blockPowers.filter((power) => power > 0 && toLufs(power) > ABSOLUTE_GATE_LUFS);
	if (absolute.length === 0) return Number.NEGATIVE_INFINITY;
	const relativeGate = toLufs(absolute.reduce((sum, power) => sum + power, 0) / absolute.length) + RELATIVE_GATE_LU;
	const gated = absolute.filter((power) => toLufs(power) > relativeGate);
	return toLufs(gated.reduce((sum, power) => sum + power, 0) / gated.length);
}

/**
 * Look-ahead peak limiter, applied in place across all channels with one linked gain so the stereo image holds.
 * The gain falls ahead of each peak (look-ahead window) and recovers with a smooth release.
 */
export function limitPeaks({
	channels,
	sampleRate,
	ceiling,
}: {
	channels: Float32Array[];
	sampleRate: number;
	ceiling: number;
}): void {
	if (channels.length === 0) return;
	const length = channels[0].length;
	const lookahead = Math.max(1, Math.round(LIMITER_LOOKAHEAD_SECONDS * sampleRate));
	const required = new Float32Array(length);
	for (let index = 0; index < length; index++) {
		let peak = 0;
		for (const channel of channels) peak = Math.max(peak, Math.abs(channel[index]));
		required[index] = peak > ceiling ? ceiling / peak : 1;
	}
	// Each sample takes the lowest gain needed anywhere in the next `lookahead` samples, so the gain is already down
	// when the peak arrives. Then the gain rises back with a one-pole release.
	const release = Math.exp(-1 / (LIMITER_RELEASE_SECONDS * sampleRate));
	let gain = 1;
	const window: number[] = [];
	const envelope = new Float32Array(length);
	for (let index = length - 1; index >= 0; index--) {
		// Monotonic deque of minima over [index, index + lookahead).
		while (window.length > 0 && required[window[window.length - 1]] >= required[index]) window.pop();
		window.push(index);
		while (window[0] >= index + lookahead) window.shift();
		envelope[index] = required[window[0]];
	}
	for (let index = 0; index < length; index++) {
		const target = envelope[index];
		gain = target < gain ? target : target - (target - gain) * release;
		for (const channel of channels) {
			const value = channel[index] * gain;
			channel[index] = Math.max(-ceiling, Math.min(ceiling, value));
		}
	}
}

/**
 * Gain the channels in place to the target integrated loudness, then hold peaks under the ceiling.
 * Returns what was measured and applied, so the export can report it. Silence is left untouched.
 */
export function normalizeLoudness({
	channels,
	sampleRate,
	targetLufs = SOCIAL_LOUDNESS_TARGET_LUFS,
	ceilingDbfs = PEAK_CEILING_DBFS,
}: {
	channels: Float32Array[];
	sampleRate: number;
	targetLufs?: number;
	ceilingDbfs?: number;
}): { measuredLufs: number; gainDb: number } {
	const measuredLufs = measureIntegratedLoudness({ channels, sampleRate });
	if (!Number.isFinite(measuredLufs)) return { measuredLufs, gainDb: 0 };
	// Limiting takes some loudness back off peaky speech, so measure again and top up (a couple of passes converge).
	let totalGainDb = 0;
	let current = measuredLufs;
	for (let pass = 0; pass < NORMALIZE_PASSES && Math.abs(targetLufs - current) > NORMALIZE_TOLERANCE_LU; pass++) {
		const gainDb = Math.min(MAX_GAIN_DB - totalGainDb, targetLufs - current);
		const gain = 10 ** (gainDb / 20);
		for (const channel of channels) {
			for (let index = 0; index < channel.length; index++) channel[index] *= gain;
		}
		limitPeaks({ channels, sampleRate, ceiling: 10 ** (ceilingDbfs / 20) });
		totalGainDb += gainDb;
		current = measureIntegratedLoudness({ channels, sampleRate });
	}
	return { measuredLufs, gainDb: totalGainDb };
}
