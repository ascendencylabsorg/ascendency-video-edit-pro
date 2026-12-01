import {
	AutoTokenizer,
	env,
	StyleTextToSpeech2Model,
	Tensor,
	type PreTrainedTokenizer,
} from "@huggingface/transformers";
import { chunkPhonemes, splitSentences } from "@/speech/chunk";
import { Lexicon, type Accent, type Dictionary } from "@/speech/g2p";
import { normalizeText } from "@/speech/normalize";
import { findVoice, SPEECH_MODEL_ID, SPEECH_SAMPLE_RATE } from "@/speech/voices";
import { joinWithSilence } from "@/speech/wav";

// Same as transcription: the ONNX Runtime comes from this site (public/ort/); only model weights and voice styles
// come from Hugging Face. The pronunciation dictionaries are served from this site (public/speech/).
if (env.backends.onnx.wasm) env.backends.onnx.wasm.wasmPaths = "/ort/";
env.allowLocalModels = false;

const STYLE_DIM = 256;
const MAX_STYLE_INDEX = 509;
const SENTENCE_GAP_SECONDS = 0.18;
const VOICE_CACHE = "speech-voices-v1";

export type SpeechWorkerMessage =
	| { type: "init" }
	| { type: "generate"; text: string; voiceId: string; speed: number }
	| { type: "cancel" };

export type SpeechWorkerResponse =
	| { type: "init-progress"; progress: number }
	| { type: "init-complete" }
	| { type: "init-error"; error: string }
	| { type: "generate-progress"; progress: number }
	| { type: "generate-complete"; samples: Float32Array; sampleRate: number }
	| { type: "generate-error"; error: string }
	| { type: "cancelled" };

let model: StyleTextToSpeech2Model | null = null;
let tokenizer: PreTrainedTokenizer | null = null;
let cancelled = false;
const lexicons = new Map<Accent, Lexicon>();
const fileBytes = new Map<string, { loaded: number; total: number }>();

const post = ({ response, transfer = [] }: { response: SpeechWorkerResponse; transfer?: Transferable[] }) =>
	self.postMessage(response, { transfer });

const errorText = ({ error, fallback }: { error: unknown; fallback: string }) =>
	error instanceof Error ? error.message : fallback;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

function isDictionary(value: unknown): value is Dictionary {
	return isRecord(value) && !Array.isArray(value);
}

self.onmessage = async (event: MessageEvent<SpeechWorkerMessage>) => {
	const message = event.data;
	if (message.type === "init") await handleInit();
	if (message.type === "generate") await handleGenerate(message);
	if (message.type === "cancel") {
		cancelled = true;
		post({ response: { type: "cancelled" } });
	}
};

function reportDownload(info: { status?: string; file?: string; loaded?: number; total?: number }) {
	if (!info.file) return;
	if (info.status === "progress" && (info.total ?? 0) > 0) {
		fileBytes.set(info.file, { loaded: info.loaded ?? 0, total: info.total ?? 0 });
	}
	let loaded = 0;
	let total = 0;
	for (const entry of fileBytes.values()) {
		loaded += entry.loaded;
		total += entry.total;
	}
	if (total > 0) post({ response: { type: "init-progress", progress: Math.floor((loaded / total) * 100) } });
}

async function handleInit() {
	try {
		fileBytes.clear();
		[model, tokenizer] = await Promise.all([
			StyleTextToSpeech2Model.from_pretrained(SPEECH_MODEL_ID, {
				dtype: "q8",
				device: "wasm",
				progress_callback: reportDownload,
			}),
			AutoTokenizer.from_pretrained(SPEECH_MODEL_ID),
		]);
		post({ response: { type: "init-complete" } });
	} catch (error) {
		post({ response: { type: "init-error", error: errorText({ error, fallback: "Could not load the voice model" }) } });
	}
}

async function fetchJson(url: string): Promise<Dictionary> {
	const response = await fetch(url);
	if (!response.ok) throw new Error(`Could not load ${url} (${response.status})`);
	const parsed: unknown = await response.json();
	if (!isDictionary(parsed)) throw new Error(`${url} is not a pronunciation dictionary`);
	return parsed;
}

async function getLexicon(accent: Accent): Promise<Lexicon> {
	const cached = lexicons.get(accent);
	if (cached) return cached;
	const [gold, silver] = await Promise.all([
		fetchJson(`/speech/${accent}_gold.json`),
		fetchJson(`/speech/${accent}_silver.json`),
	]);
	const lexicon = new Lexicon({ accent, dictionaries: [gold, silver] });
	lexicons.set(accent, lexicon);
	return lexicon;
}

/** Voice style files are 0.5 MB each; keep them in the browser's cache so each is downloaded once. */
async function getVoiceStyles(voiceId: string): Promise<Float32Array> {
	const url = `https://huggingface.co/${SPEECH_MODEL_ID}/resolve/main/voices/${voiceId}.bin`;
	const cache = typeof caches === "undefined" ? null : await caches.open(VOICE_CACHE);
	let response = cache ? await cache.match(url) : undefined;
	if (!response) {
		const fetched = await fetch(url);
		if (!fetched.ok) throw new Error(`Could not load the ${voiceId} voice (${fetched.status})`);
		await cache?.put(url, fetched.clone());
		response = fetched;
	}
	return new Float32Array(await response.arrayBuffer());
}

async function speakChunk({
	phonemes,
	styles,
	speed,
}: {
	phonemes: string;
	styles: Float32Array;
	speed: number;
}): Promise<Float32Array> {
	if (!model || !tokenizer) throw new Error("The voice model is not loaded");
	const encoded: unknown = tokenizer(phonemes, { truncation: true });
	const inputIds = isRecord(encoded) ? encoded.input_ids : null;
	if (!(inputIds instanceof Tensor)) throw new Error("The tokenizer returned no input ids");
	const tokenCount = Math.min(Math.max(Number(inputIds.dims.at(-1) ?? 0) - 2, 0), MAX_STYLE_INDEX);
	const style = styles.slice(tokenCount * STYLE_DIM, (tokenCount + 1) * STYLE_DIM);
	const output: unknown = await model({
		input_ids: inputIds,
		style: new Tensor("float32", style, [1, STYLE_DIM]),
		speed: new Tensor("float32", [speed], [1]),
	});
	const waveform = isRecord(output) ? output.waveform : null;
	if (!(waveform instanceof Tensor) || !(waveform.data instanceof Float32Array)) {
		throw new Error("The voice model returned no audio");
	}
	return new Float32Array(waveform.data);
}

async function handleGenerate({ text, voiceId, speed }: { text: string; voiceId: string; speed: number }) {
	cancelled = false;
	try {
		const voice = findVoice(voiceId);
		const [lexicon, styles] = await Promise.all([getLexicon(voice.accent), getVoiceStyles(voice.id)]);
		const chunks = splitSentences(normalizeText(text))
			.flatMap((sentence) => chunkPhonemes({ phonemes: lexicon.phonemize(sentence) }))
			.filter((chunk) => /[\p{L}ᵊᵻ]/u.test(chunk));
		if (chunks.length === 0) throw new Error("There is nothing to read in that text");

		const segments: Float32Array[] = [];
		for (const [index, phonemes] of chunks.entries()) {
			if (cancelled) return;
			segments.push(await speakChunk({ phonemes, styles, speed }));
			post({ response: { type: "generate-progress", progress: Math.round(((index + 1) / chunks.length) * 100) } });
		}
		const samples = joinWithSilence({ segments, sampleRate: SPEECH_SAMPLE_RATE, gapSeconds: SENTENCE_GAP_SECONDS });
		post({ response: { type: "generate-complete", samples, sampleRate: SPEECH_SAMPLE_RATE }, transfer: [samples.buffer] });
	} catch (error) {
		if (!cancelled) post({ response: { type: "generate-error", error: errorText({ error, fallback: "Could not generate speech" }) } });
	}
}
