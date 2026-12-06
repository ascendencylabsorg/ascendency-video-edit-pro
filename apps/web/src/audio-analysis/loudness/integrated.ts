import { applyBiquad, kWeightingFilters } from "./k-weighting";

export const ABSOLUTE_GATE_LUFS = -70;
export const RELATIVE_GATE_LU = -10;

const LOUDNESS_OFFSET = -0.691;
const BLOCK_SECONDS = 0.4;
const HOP_SECONDS = 0.1;

/**
 * Integrated loudness in LUFS (BS.1770-4 / EBU R128) for 1 or 2 channels.
 * Returns -Infinity when no gated block survives.
 */
export function integratedLoudness({
	channels,
	sampleRate,
}: {
	channels: Float32Array[];
	sampleRate: number;
}): number {
	if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
		throw new RangeError("sampleRate must be a positive number");
	}
	if (channels.length !== 1 && channels.length !== 2) {
		throw new RangeError("1 or 2 channels are supported");
	}

	let length = channels[0]?.length ?? 0;
	for (const channel of channels) {
		length = Math.min(length, channel.length);
	}

	const [stage1, stage2] = kWeightingFilters(sampleRate);
	const weighted = channels.map((channel) =>
		// Stage 1 output stays in double precision going into stage 2.
		applyBiquad({
			input: applyBiquad({ input: channel, filter: stage1 }),
			filter: stage2,
		}),
	);

	const blockLength = Math.round(BLOCK_SECONDS * sampleRate);
	const blockStep = Math.round(HOP_SECONDS * sampleRate);
	if (blockLength < 1 || blockStep < 1) return -Infinity;

	const blockSums: number[] = [];
	for (let start = 0; start + blockLength <= length; start += blockStep) {
		let sum = 0;
		for (const samples of weighted) {
			let squares = 0;
			for (let i = start; i < start + blockLength; i++) {
				const sample = samples[i] as number;
				squares += sample * sample;
			}
			sum += squares / blockLength;
		}
		blockSums.push(sum);
	}

	if (blockSums.length === 0) return -Infinity;

	const blockLoudness = blockSums.map(toLoudness);

	const absoluteGated = blockSums.filter(
		(_, index) => (blockLoudness[index] as number) > ABSOLUTE_GATE_LUFS,
	);
	if (absoluteGated.length === 0) return -Infinity;

	const absoluteMean =
		absoluteGated.reduce((total, value) => total + value, 0) /
		absoluteGated.length;
	const relativeThreshold = toLoudness(absoluteMean) + RELATIVE_GATE_LU;

	const kept = absoluteGated.filter(
		(sum) => toLoudness(sum) > relativeThreshold,
	);
	if (kept.length === 0) return -Infinity;

	const mean = kept.reduce((total, value) => total + value, 0) / kept.length;
	return toLoudness(mean);
}

export function gainToTarget({
	measuredLufs,
	targetLufs,
}: {
	measuredLufs: number;
	targetLufs: number;
}): number {
	if (!Number.isFinite(measuredLufs)) return 0;
	return targetLufs - measuredLufs;
}

function toLoudness(meanSquareSum: number): number {
	if (meanSquareSum <= 0) return -Infinity;
	return LOUDNESS_OFFSET + 10 * Math.log10(meanSquareSum);
}
