import type { TranscriptionSegment, CaptionChunk } from "@/transcription/types";
import {
	DEFAULT_WORDS_PER_CAPTION,
	MIN_CAPTION_DURATION_SECONDS,
} from "@/transcription/caption-defaults";

type TimedChunk = { text: string; start: number; end: number };

/**
 * Splits transcription segments into short captions that stay on the speech they show.
 *
 * Real word timings set each chunk's first-word start and last-word end. Without them, each segment's real time is
 * shared between its chunks by word count, so its last caption ends when the segment does.
 * A short caption is held towards `minDuration` only into the silence that follows it: never over the
 * next caption and never past `maxEnd` (the end of the transcribed audio). Holding every chunk for the minimum, and
 * starting each one after the last, made fast speech drift later and later: on a 77.6 s clip the last caption started
 * at 93.2 s and the timeline grew a 16 s black tail.
 */
export function buildCaptionChunks({
	segments,
	wordsPerChunk = DEFAULT_WORDS_PER_CAPTION,
	minDuration = MIN_CAPTION_DURATION_SECONDS,
	maxEnd = Number.POSITIVE_INFINITY,
}: {
	segments: TranscriptionSegment[];
	wordsPerChunk?: number;
	minDuration?: number;
	/** End of the transcribed audio, in seconds. No caption starts or ends after it. */
	maxEnd?: number;
}): CaptionChunk[] {
	const timed = orderedSegments({ segments, maxEnd }).flatMap((segment) =>
		splitSegment({ segment, wordsPerChunk }),
	);

	const captions: CaptionChunk[] = [];
	let previousEnd = 0;
	timed.forEach((chunk, index) => {
		const start = Math.max(chunk.start, previousEnd);
		const nextStart = timed[index + 1]?.start ?? maxEnd;
		// Space this caption may use: up to the next caption, or its own length if the next one overlaps it.
		const limit = Math.min(
			maxEnd,
			nextStart > start ? nextStart : start + (chunk.end - chunk.start),
		);
		const end = Math.min(limit, Math.max(chunk.end, start + minDuration));
		if (end <= start) return;
		captions.push({
			text: chunk.text,
			startTime: start,
			duration: end - start,
		});
		previousEnd = end;
	});
	return captions;
}

function orderedSegments({
	segments,
	maxEnd,
}: {
	segments: TranscriptionSegment[];
	maxEnd: number;
}): TranscriptionSegment[] {
	return segments
		.map((segment) => {
			const start = Math.max(0, segment.start);
			return {
				...segment,
				text: segment.text.trim(),
				start,
				end: Math.min(maxEnd, Math.max(start, segment.end)),
			};
		})
		.filter(
			(segment) =>
				segment.text !== "" &&
				Number.isFinite(segment.start) &&
				segment.start < maxEnd,
		)
		.sort((a, b) => a.start - b.start);
}

function splitSegment({
	segment,
	wordsPerChunk,
}: {
	segment: TranscriptionSegment;
	wordsPerChunk: number;
}): TimedChunk[] {
	if (segment.words?.length) {
		const chunks: TimedChunk[] = [];
		// Model words retain their spacing, including languages without spaces.
		// Also accept callers supplying trimmed words for space-separated text.
		const separator =
			segment.words.some((word) => word.text !== word.text.trim()) ||
			!/\s/u.test(segment.text.trim())
				? ""
				: " ";
		for (let first = 0; first < segment.words.length; first += wordsPerChunk) {
			const words = segment.words.slice(first, first + wordsPerChunk);
			chunks.push({
				text: words
					.map((word) => word.text)
					.join(separator)
					.trim(),
				start: words[0].start,
				end: words[words.length - 1].end,
			});
		}
		return chunks;
	}
	const words = segment.text.split(/\s+/);
	const duration = segment.end - segment.start;
	const chunks: TimedChunk[] = [];
	for (let first = 0; first < words.length; first += wordsPerChunk) {
		const last = Math.min(words.length, first + wordsPerChunk);
		chunks.push({
			text: words.slice(first, last).join(" "),
			start: segment.start + (duration * first) / words.length,
			end: segment.start + (duration * last) / words.length,
		});
	}
	return chunks;
}
