/**
 * Export-time hiss reduction: one gate setting for every channel.
 *
 * Gating each channel against its own estimated floor lets the channels open
 * and close at slightly different moments, which shifts the stereo image as
 * the background comes and goes. So the floor is measured once on the mono mix
 * and the same threshold is handed to every channel, keeping their gains locked
 * together.
 *
 * Runs on the export path only; preview and playback are untouched.
 */
import {
	GATE_THRESHOLD_OFFSET_DB,
	applyNoiseGate,
	estimateNoiseFloorDb,
} from "@/audio-analysis/noise";

/**
 * Gates the channels in place with a single threshold measured on their mix.
 *
 * Writes through the caller's own buffers: the export pipeline hands us the
 * AudioBuffer's own channel data, the same arrays `normalizeLoudness` rewrites
 * right next to this call.
 */
export function reduceHissInChannels({
	channels,
	sampleRate,
}: {
	channels: Float32Array[];
	sampleRate: number;
}): void {
	if (channels.length === 0) return;

	const frameCount = (channels[0] as Float32Array).length;
	const mix = new Float32Array(frameCount);
	for (const channel of channels) {
		for (let index = 0; index < frameCount; index++) {
			mix[index] =
				(mix[index] as number) + (channel[index] as number) / channels.length;
		}
	}

	const thresholdDb =
		estimateNoiseFloorDb({ samples: mix, sampleRate }) +
		GATE_THRESHOLD_OFFSET_DB;

	for (const channel of channels) {
		const gated = applyNoiseGate({
			samples: channel,
			sampleRate,
			options: { thresholdDb },
		});
		channel.set(gated);
	}
}
