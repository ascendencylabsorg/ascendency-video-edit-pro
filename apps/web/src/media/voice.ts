import { PitchShifter } from "soundtouchjs";

/** Per-clip voice changer: semitone offsets applied to the clip's audio. */
export const VOICE_PRESETS = {
	none: 0,
	deep: -5,
	low: -2,
	high: 3,
	chipmunk: 7,
} as const;

export type VoicePreset = keyof typeof VOICE_PRESETS;

const VOICE_NAMES: string[] = Object.keys(VOICE_PRESETS);

// Type predicates must take their subject positionally, so this one is exempt
// from the repo's object-params rule.
function isVoicePreset(value: unknown): value is VoicePreset {
	return typeof value === "string" && VOICE_NAMES.includes(value);
}

/** The preset named in `params.voice`, or "none" for anything unknown/missing. */
export function voiceOf({
	params,
}: {
	params: Record<string, unknown>;
}): VoicePreset {
	const voice = params.voice;
	return isVoicePreset(voice) ? voice : "none";
}

/** Semitones to a playback-rate ratio, i.e. the pitch multiplier. */
export function pitchRatio({ semitones }: { semitones: number }): number {
	return 2 ** (semitones / 12);
}

export function shouldChangeVoice({
	params,
}: {
	params: Record<string, unknown>;
}): boolean {
	return voiceOf({ params }) !== "none";
}

/**
 * Pitches a copy of `buffer`, leaving the source untouched.
 *
 * The source buffer is shared with preview and with every other clip cut from
 * the same media, so it must never be modified in place here.
 */
export async function voiceChangedCopy({
	context,
	buffer,
	voice,
}: {
	context: BaseAudioContext;
	buffer: AudioBuffer;
	voice: VoicePreset;
}): Promise<AudioBuffer> {
	if (voice === "none") {
		return buffer;
	}

	const numChannels = Math.max(1, Math.min(2, buffer.numberOfChannels));
	const sampleRate = buffer.sampleRate;
	const outputLength = buffer.length;

	// soundtouchjs reads raw channel data and does not respect the source
	// buffer's native sample rate, so the shifter runs in an OfflineAudioContext
	// at that same rate and the result keeps the source's length and rate.
	const nativeBuffer = context.createBuffer(
		numChannels,
		outputLength,
		sampleRate,
	);
	for (let channel = 0; channel < numChannels; channel++) {
		nativeBuffer.copyToChannel(
			buffer.getChannelData(Math.min(channel, buffer.numberOfChannels - 1)),
			channel,
		);
	}

	const stretchCtx = new OfflineAudioContext(
		numChannels,
		outputLength,
		sampleRate,
	);
	const shifter = new PitchShifter(stretchCtx, nativeBuffer, 4096);
	shifter.tempo = 1;
	shifter.pitch = pitchRatio({ semitones: VOICE_PRESETS[voice] });
	shifter.connect(stretchCtx.destination);
	return stretchCtx.startRendering();
}
