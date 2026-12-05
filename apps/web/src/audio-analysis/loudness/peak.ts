export const TRUE_PEAK_OVERSAMPLE = 4;
export const TRUE_PEAK_LIMIT_DB = -1;
export const PEAK_FIX_MIN_VOLUME_DB = -60;

const TAP_START = -6;
const TAP_COUNT = 12;
const TAP_HALF_WIDTH = 6;

function sinc(value: number): number {
	if (value === 0) return 1;
	const scaled = Math.PI * value;
	return Math.sin(scaled) / scaled;
}

/**
 * Windowed-sinc taps for the fractional phases (1/4, 2/4, 3/4 of a sample).
 * The Hann window is centred on the interpolation point, and each phase's taps
 * are normalised to sum to 1 so the interpolator has unity DC gain.
 */
function buildInterpolationTaps(): number[][] {
	const phases: number[][] = [];
	for (let phase = 1; phase < TRUE_PEAK_OVERSAMPLE; phase++) {
		const offset = phase / TRUE_PEAK_OVERSAMPLE;
		const taps: number[] = [];
		let sum = 0;
		for (let index = 0; index < TAP_COUNT; index++) {
			const distance = offset - (TAP_START + index);
			const window =
				Math.abs(distance) < TAP_HALF_WIDTH
					? 0.5 * (1 + Math.cos((Math.PI * distance) / TAP_HALF_WIDTH))
					: 0;
			const tap = sinc(distance) * window;
			taps.push(tap);
			sum += tap;
		}
		phases.push(taps.map((tap) => tap / sum));
	}
	return phases;
}

const INTERPOLATION_TAPS = buildInterpolationTaps();

function toDb(amplitude: number): number {
	if (!(amplitude > 0)) return -Infinity;
	return 20 * Math.log10(amplitude);
}

/** Highest absolute sample value across the channels, in dBFS. */
export function samplePeakDb({
	channels,
}: {
	channels: Float32Array[];
}): number {
	let peak = 0;
	for (const channel of channels) {
		for (const sample of channel) {
			const magnitude = Math.abs(sample);
			if (magnitude > peak) peak = magnitude;
		}
	}
	return toDb(peak);
}

/**
 * Inter-sample peak in dBTP: the highest magnitude of the samples and of the
 * values interpolated at 1/4 sample steps between them.
 */
export function truePeakDb({ channels }: { channels: Float32Array[] }): number {
	let peak = 0;
	for (const channel of channels) {
		const length = channel.length;
		for (let index = 0; index < length; index++) {
			const magnitude = Math.abs(channel[index] as number);
			if (magnitude > peak) peak = magnitude;

			for (const taps of INTERPOLATION_TAPS) {
				let interpolated = 0;
				for (let tap = 0; tap < TAP_COUNT; tap++) {
					const sampleIndex = index + TAP_START + tap;
					if (sampleIndex < 0 || sampleIndex >= length) continue;
					interpolated +=
						(channel[sampleIndex] as number) * (taps[tap] as number);
				}
				const interpolatedMagnitude = Math.abs(interpolated);
				if (interpolatedMagnitude > peak) peak = interpolatedMagnitude;
			}
		}
	}
	return Math.max(toDb(peak), samplePeakDb({ channels }));
}

/** The peak a listener actually hears once the clip's own volume is applied. */
export function playedPeakDb({
	sourcePeakDb,
	volumeDb,
}: {
	sourcePeakDb: number;
	volumeDb: number;
}): number {
	if (sourcePeakDb === -Infinity) return -Infinity;
	return sourcePeakDb + volumeDb;
}

/**
 * The clip volume that brings the played peak down to the delivery ceiling,
 * or null when it already fits (or the source is silent). Never asks for a
 * volume below PEAK_FIX_MIN_VOLUME_DB; the result is rounded to 0.1 dB.
 */
export function peakFixVolumeDb({
	sourcePeakDb,
	volumeDb,
	limitDb = TRUE_PEAK_LIMIT_DB,
}: {
	sourcePeakDb: number;
	volumeDb: number;
	limitDb?: number;
}): number | null {
	if (sourcePeakDb === -Infinity) return null;
	if (playedPeakDb({ sourcePeakDb, volumeDb }) <= limitDb) return null;
	const raw = Math.max(PEAK_FIX_MIN_VOLUME_DB, limitDb - sourcePeakDb);
	return Math.round(raw * 10) / 10;
}
