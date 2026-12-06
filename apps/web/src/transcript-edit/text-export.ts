/**
 * Plain-text export for edit-by-transcript.
 *
 * Pure: turns the transcript words plus the struck-through set into readable
 * paragraphs for a video description or a blog post. Nothing here cuts
 * anything — the existing Cut button still does that.
 */

import { safeFileBase } from "@/interchange/timeline-file";
import type { CaptionLine } from "@/subtitles/write";

/** A silent gap this long always starts a new paragraph. */
export const PARAGRAPH_GAP_SECONDS = 1.5;

/** A sentence ending only starts a new paragraph once silence passes this. */
const SENTENCE_GAP_SECONDS = 0.6;

/** Most words a subtitle line may hold. */
export const SRT_MAX_WORDS = 7;

/** Most characters a subtitle line may hold. */
export const SRT_MAX_CHARS = 42;

/** A silent gap this long always starts a new subtitle line. */
export const SRT_GAP_SECONDS = 0.6;

/** True when the word closes a sentence, e.g. " here.". */
function endsSentence({ text }: { text: string }): boolean {
	const trimmed = text.trim();
	return (
		trimmed.endsWith(".") || trimmed.endsWith("?") || trimmed.endsWith("!")
	);
}

/** "[MM:SS] ", or "[H:MM:SS] " past an hour, for a word starting at `start`. */
function timeLabel({ start }: { start: number }): string {
	const total = Math.floor(start);
	const seconds = total % 60;
	const minutes = Math.floor(total / 60) % 60;
	const hours = Math.floor(total / 3600);
	const body = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;

	return hours > 0 ? `[${hours}:${body}] ` : `[${body}] `;
}

/** True when `word` begins a new paragraph after `previous`. */
function startsParagraph({
	previous,
	word,
}: {
	previous: { text: string; end: number };
	word: { start: number };
}): boolean {
	const gap = word.start - previous.end;
	if (gap >= PARAGRAPH_GAP_SECONDS) return true;

	return endsSentence({ text: previous.text }) && gap >= SENTENCE_GAP_SECONDS;
}

/**
 * The kept words as paragraphs, each separated by "\n\n" — or by "\n" with a
 * leading timecode when `withTimes` is set. An empty result means nothing is
 * left to copy.
 */
export function transcriptToText({
	words,
	deleted,
	withTimes,
}: {
	words: { text: string; start: number; end: number }[];
	deleted?: ReadonlySet<number>;
	withTimes: boolean;
}): string {
	const kept = words.filter((_, index) => !deleted?.has(index));
	if (kept.length === 0) return "";

	const paragraphs: { start: number; words: string[] }[] = [];
	let previous: { text: string; start: number; end: number } | null = null;

	for (const word of kept) {
		const last = paragraphs.at(-1);

		if (
			last !== undefined &&
			previous !== null &&
			!startsParagraph({ previous, word })
		) {
			last.words.push(word.text.trim());
			previous = word;
			continue;
		}

		paragraphs.push({ start: word.start, words: [word.text.trim()] });
		previous = word;
	}

	const separator = withTimes ? "\n" : "\n\n";

	return paragraphs
		.map((paragraph) => {
			const body = paragraph.words.join(" ");
			return withTimes
				? `${timeLabel({ start: paragraph.start })}${body}`
				: body;
		})
		.join(separator);
}

/**
 * The kept words as subtitle lines, each a single caption cue. Breaks on the
 * word count, the character budget, a long gap, or the end of a sentence.
 */
export function transcriptToCaptionLines({
	words,
	deleted,
}: {
	words: { text: string; start: number; end: number }[];
	deleted?: ReadonlySet<number>;
}): CaptionLine[] {
	const kept = words.filter((_, index) => !deleted?.has(index));
	if (kept.length === 0) return [];

	const lines: CaptionLine[] = [];
	let current: { start: number; end: number; words: string[] } | null = null;
	let previous: { text: string; start: number; end: number } | null = null;

	for (const word of kept) {
		const text = word.text.trim();
		if (current !== null && previous !== null) {
			const full = current.words.length >= SRT_MAX_WORDS;
			const tooLong = [...current.words, text].join(" ").length > SRT_MAX_CHARS;
			const longGap = word.start - previous.end >= SRT_GAP_SECONDS;

			if (
				!full &&
				!tooLong &&
				!longGap &&
				!endsSentence({ text: previous.text })
			) {
				current.words.push(text);
				current.end = word.end;
				previous = word;
				continue;
			}
		}

		if (current !== null) {
			lines.push({
				start: current.start,
				end: current.end,
				text: current.words.join(" "),
			});
		}
		current = { start: word.start, end: word.end, words: [text] };
		previous = word;
	}

	if (current !== null) {
		lines.push({
			start: current.start,
			end: current.end,
			text: current.words.join(" "),
		});
	}

	return lines;
}

/** The clip name without its extension, sanitized for a file name. */
function transcriptBase({ clipName }: { clipName: string }): string {
	return safeFileBase(clipName.replace(/\.[^./]+$/, ""));
}

/** The shared download name for a clip's export, e.g. "talk transcript". */
function transcriptDownloadBase({ clipName }: { clipName: string }): string {
	return `${transcriptBase({ clipName })} transcript`;
}

/** The download name for a clip's transcript, e.g. "talk transcript.txt". */
export function transcriptFileName({ clipName }: { clipName: string }): string {
	return `${transcriptDownloadBase({ clipName })}.txt`;
}

/** The download name for a clip's subtitles, e.g. "talk transcript.srt". */
export function transcriptSrtFileName({
	clipName,
}: {
	clipName: string;
}): string {
	return `${transcriptDownloadBase({ clipName })}.srt`;
}

/** The download name for a clip's WebVTT captions, e.g. "talk transcript.vtt". */
export function transcriptVttFileName({
	clipName,
}: {
	clipName: string;
}): string {
	return `${transcriptDownloadBase({ clipName })}.vtt`;
}
