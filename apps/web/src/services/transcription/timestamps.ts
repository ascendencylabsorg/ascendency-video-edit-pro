import type {
	TranscriptionSegment,
	TranscriptionWord,
} from "@/transcription/types";

// Transformers.js 3.8.1 pipelines.js:1693-1705. The tokenizer can also return
// null endpoints (tokenizers.js:3839), although the public Chunk type omits null.
export interface TimestampOutput {
	text: string;
	chunks?: { text: string; timestamp: [number | null, number | null] }[];
}

type TimedTranscript = { text: string; segments: TranscriptionSegment[] };

/**
 * Word chunks already have global seconds and merged strides from _decode_asr.
 * Keep their text order, clamp timestamps to the audio, and prevent overlaps.
 * Missing endpoints are not word timings: ask for the phrase fallback instead.
 * Word mode discards phrase boundaries, so all words belong to one segment.
 */
export function mapWordSegments({
	result,
	audioDuration,
}: {
	result: TimestampOutput;
	audioDuration: number;
}): TranscriptionSegment[] | undefined {
	if (!result.chunks?.length) return result.text.trim() ? undefined : [];

	const words: TranscriptionWord[] = [];
	for (const chunk of result.chunks) {
		const text = chunk.text;
		if (!text.trim()) continue;
		const [rawStart, rawEnd] = chunk.timestamp;
		if (
			rawStart === null ||
			rawEnd === null ||
			!Number.isFinite(rawStart) ||
			!Number.isFinite(rawEnd) ||
			/\s/u.test(text.trim())
		) {
			return undefined;
		}
		const start = Math.min(
			audioDuration,
			Math.max(0, words.at(-1)?.end ?? 0, rawStart),
		);
		const end = Math.min(audioDuration, Math.max(start, rawEnd));
		words.push({ text, start, end });
	}
	if (!words.length) return result.text.trim() ? undefined : [];
	return [
		{
			text: result.text,
			start: words[0].start,
			end: words[words.length - 1].end,
			words,
		},
	];
}

export function mapPhraseSegments({
	result,
}: {
	result: TimestampOutput;
}): TranscriptionSegment[] {
	return (result.chunks ?? [])
		.filter((chunk) => chunk.timestamp && chunk.timestamp.length >= 2)
		.map((chunk) => ({
			text: chunk.text,
			start: chunk.timestamp[0] ?? 0,
			end: chunk.timestamp[1] ?? chunk.timestamp[0] ?? 0,
		}));
}

/** Retry without word alignment when a model lacks usable word timestamps. */
export async function transcribeWithWordTimestamps({
	transcribe,
	audioDuration,
	isCancelled = () => false,
}: {
	transcribe: (options: {
		returnTimestamps: "word" | true;
	}) => Promise<TimestampOutput | TimestampOutput[]>;
	audioDuration: number;
	isCancelled?: () => boolean;
}): Promise<TimedTranscript | undefined> {
	let wordResult: TimestampOutput | undefined;
	try {
		const rawResult = await transcribe({ returnTimestamps: "word" });
		if (isCancelled()) return;
		wordResult = Array.isArray(rawResult) ? rawResult[0] : rawResult;
		if (wordResult) {
			const segments = mapWordSegments({ result: wordResult, audioDuration });
			if (segments) return { text: wordResult.text, segments };
		}
	} catch {
		// Word alignment is optional. The phrase pass still gets a chance.
	}
	if (isCancelled()) return;

	try {
		const rawResult = await transcribe({ returnTimestamps: true });
		if (isCancelled()) return;
		const result = Array.isArray(rawResult) ? rawResult[0] : rawResult;
		if (!result) throw new Error("Transcription returned no result");
		return { text: result.text, segments: mapPhraseSegments({ result }) };
	} catch (error) {
		if (isCancelled()) return;
		// Preserve an already decoded transcript if retrying alignment also fails.
		if (wordResult)
			return {
				text: wordResult.text,
				segments: mapPhraseSegments({ result: wordResult }),
			};
		throw error;
	}
}
