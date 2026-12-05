import { VOLUME_DB_MAX, VOLUME_DB_MIN } from "@/timeline/audio-constants";
import { gainToTarget } from "./integrated";

export const DEFAULT_TARGET_LUFS = -14;

/** 0 dB, i.e. the source at its recorded level. */
export const UNITY_VOLUME_DB = 0;

const MIN_TARGET_LUFS = -70;
const MAX_TARGET_LUFS = 0;

export interface LoudnessMeasurement {
	trackId: string;
	elementId: string;
	name: string;
	measuredLufs: number;
}

export interface VolumeChange {
	trackId: string;
	elementId: string;
	volumeDb: number;
	clamped: boolean;
}

/**
 * Turns source loudness measurements into per-clip volume settings.
 * Pure: the input measurements are never touched.
 */
export function planLoudnessNormalization({
	measurements,
	targetLufs = DEFAULT_TARGET_LUFS,
}: {
	measurements: LoudnessMeasurement[];
	targetLufs?: number;
}): { changes: VolumeChange[]; warnings: string[] } {
	if (
		!Number.isFinite(targetLufs) ||
		targetLufs < MIN_TARGET_LUFS ||
		targetLufs > MAX_TARGET_LUFS
	) {
		throw new RangeError(
			`targetLufs must be a finite number between ${MIN_TARGET_LUFS} and ${MAX_TARGET_LUFS}`,
		);
	}

	const changes: VolumeChange[] = [];
	const warnings: string[] = [];

	for (const measurement of measurements) {
		const { trackId, elementId, name, measuredLufs } = measurement;

		if (!Number.isFinite(measuredLufs)) {
			warnings.push(`"${name}" is silent; volume left unchanged.`);
			continue;
		}

		// The measurement is of the source at 0 dB, so the needed gain is the
		// volume that reaches the target no matter what the clip is set to now.
		const raw = gainToTarget({ measuredLufs, targetLufs });
		const volumeDb = roundTo({
			value: clamp({ value: raw, min: VOLUME_DB_MIN, max: VOLUME_DB_MAX }),
			decimals: 2,
		});
		const clamped = raw < VOLUME_DB_MIN || raw > VOLUME_DB_MAX;

		if (clamped) {
			warnings.push(
				`"${name}" needs ${raw.toFixed(1)} dB to reach ${targetLufs} LUFS; set to the limit ${volumeDb} dB.`,
			);
		}

		changes.push({ trackId, elementId, volumeDb, clamped });
	}

	return { changes, warnings };
}

/**
 * Pairs measured source loudness with the track each clip belongs to, ready for
 * planLoudnessNormalization.
 */
export function trackLoudnessMeasurements({
	trackId,
	clips,
}: {
	trackId: string;
	clips: readonly { elementId: string; name: string; lufs: number }[];
}): LoudnessMeasurement[] {
	return clips.map((clip) => ({
		trackId,
		elementId: clip.elementId,
		name: clip.name,
		measuredLufs: clip.lufs,
	}));
}

/**
 * A single change that returns one clip to its recorded level.
 */
export function resetVolumeChange({
	trackId,
	elementId,
}: {
	trackId: string;
	elementId: string;
}): VolumeChange {
	return { trackId, elementId, volumeDb: UNITY_VOLUME_DB, clamped: false };
}

/**
 * Changes that return every listed clip on a track to its recorded level.
 */
export function resetVolumeChanges({
	trackId,
	elementIds,
}: {
	trackId: string;
	elementIds: readonly string[];
}): VolumeChange[] {
	return elementIds.map((elementId) =>
		resetVolumeChange({ trackId, elementId }),
	);
}

function clamp({
	value,
	min,
	max,
}: {
	value: number;
	min: number;
	max: number;
}): number {
	return Math.min(Math.max(value, min), max);
}

function roundTo({
	value,
	decimals,
}: {
	value: number;
	decimals: number;
}): number {
	const factor = 10 ** decimals;
	const rounded = Math.round(value * factor) / factor;
	return rounded === 0 ? 0 : rounded;
}
