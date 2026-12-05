/**
 * Export-time volume evening: one compression and limiting setting for every
 * channel.
 *
 * Quiet passages are lifted and loud ones held back by the compressor, so the
 * whole take sits at a more even level, and the limiter catches whatever still
 * approaches full scale. Both stages derive a single linked gain from the
 * loudest channel, so the stereo image does not wander as the level changes.
 *
 * Runs on the export path only; preview and playback are untouched.
 */
import { compress, limit } from "@/audio-analysis/dynamics";

/**
 * Compresses then limits the channels in place.
 *
 * Writes through the caller's own buffers: the export pipeline hands us the
 * AudioBuffer's own channel data, the same arrays `normalizeLoudness` rewrites
 * right next to this call. `makeupDb` is 0 on purpose: loudness normalisation
 * runs right after this and sets the final level.
 */
export function evenOutChannels({
	channels,
	sampleRate,
}: {
	channels: Float32Array[];
	sampleRate: number;
}): void {
	if (channels.length === 0) return;

	const compressed = compress({
		channels,
		sampleRate,
		options: {
			thresholdDb: -24,
			ratio: 3,
			kneeDb: 6,
			attackSeconds: 0.01,
			releaseSeconds: 0.2,
			makeupDb: 0,
		},
	});
	const limited = limit({
		channels: compressed,
		sampleRate,
		options: { ceilingDb: -1 },
	});

	for (let index = 0; index < channels.length; index++) {
		(channels[index] as Float32Array).set(limited[index] as Float32Array);
	}
}
