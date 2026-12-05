/**
 * Export-time hiss reduction: one noise profile and one gate setting for
 * every channel.
 *
 * Two steps, both driven by measurements taken on the mono mix:
 *
 * 1. Spectral denoise. The mono mix's quietest frames teach a single noise
 *    profile, and every channel subtracts that same profile. This removes the
 *    hiss that continues *under* speech, which a gate cannot touch.
 * 2. Noise gate. It mutes the quiet gaps between phrases.
 *
 * Both steps share a single measurement because gating or denoising each
 * channel against its own estimate lets the channels open, close or darken at
 * slightly different moments and amounts, which shifts the stereo image as the
 * background comes and goes. So the profile and the floor are each measured
 * once on the mix and handed to every channel, keeping their gains locked
 * together.
 *
 * Runs on the export path only; preview and playback are untouched.
 */
import { learnNoiseProfile, spectralDenoise } from "@/audio-analysis/denoise";
import {
	GATE_THRESHOLD_OFFSET_DB,
	applyNoiseGate,
	estimateNoiseFloorDb,
} from "@/audio-analysis/noise";

/** Averages the channels into one buffer; callers measure that, not each channel. */
const monoMix = ({
	channels,
	frameCount,
}: {
	channels: Float32Array[];
	frameCount: number;
}): Float32Array => {
	const mix = new Float32Array(frameCount);
	for (const channel of channels) {
		for (let index = 0; index < frameCount; index++) {
			mix[index] =
				(mix[index] as number) + (channel[index] as number) / channels.length;
		}
	}
	return mix;
};

/**
 * Denoises then gates the channels in place, sharing one profile and one
 * threshold measured on their mix.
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

	const profile = learnNoiseProfile({
		samples: monoMix({ channels, frameCount }),
		sampleRate,
	});
	for (const channel of channels) {
		channel.set(spectralDenoise({ samples: channel, sampleRate, profile }));
	}

	// Measured on the denoised audio: the gate then only has to catch what
	// spectral subtraction left in the gaps.
	const denoisedMix = monoMix({ channels, frameCount });
	const thresholdDb =
		estimateNoiseFloorDb({ samples: denoisedMix, sampleRate }) +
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
