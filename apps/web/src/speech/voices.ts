import type { Accent } from "./g2p";

export type SpeechVoice = {
	id: string;
	label: string;
	accent: Accent;
};

/**
 * A curated set of Kokoro-82M voices (Apache-2.0), chosen from the voices its authors grade highest. Each voice is a
 * 0.5 MB style file loaded from the model's Hugging Face repository the first time it is used.
 */
export const SPEECH_VOICES: readonly SpeechVoice[] = [
	{ id: "bm_george", label: "George (British)", accent: "gb" },
	{ id: "bf_emma", label: "Emma (British)", accent: "gb" },
	{ id: "bm_fable", label: "Fable (British)", accent: "gb" },
	{ id: "bf_isabella", label: "Isabella (British)", accent: "gb" },
	{ id: "af_heart", label: "Heart (American)", accent: "us" },
	{ id: "af_bella", label: "Bella (American)", accent: "us" },
	{ id: "am_michael", label: "Michael (American)", accent: "us" },
	{ id: "am_fenrir", label: "Fenrir (American)", accent: "us" },
] as const;

export const DEFAULT_SPEECH_VOICE = "bm_george";
export const SPEECH_MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX";
export const SPEECH_SAMPLE_RATE = 24000;
export const MIN_SPEECH_SPEED = 0.7;
export const MAX_SPEECH_SPEED = 1.4;

export function findVoice(id: string): SpeechVoice {
	const voice = SPEECH_VOICES.find((candidate) => candidate.id === id);
	if (!voice) throw new Error(`Unknown voice: ${id}`);
	return voice;
}
