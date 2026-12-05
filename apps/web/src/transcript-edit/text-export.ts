/**
 * Plain-text export for edit-by-transcript.
 *
 * Pure: turns the transcript words plus the struck-through set into readable
 * paragraphs for a video description or a blog post. Nothing here cuts
 * anything — the existing Cut button still does that.
 */

import { safeFileBase } from "@/interchange/timeline-file";

/** A silent gap this long always starts a new paragraph. */
export const PARAGRAPH_GAP_SECONDS = 1.5;

/** A sentence ending only starts a new paragraph once silence passes this. */
const SENTENCE_GAP_SECONDS = 0.6;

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

/** The download name for a clip's transcript, e.g. "talk transcript.txt". */
export function transcriptFileName({ clipName }: { clipName: string }): string {
	const base = safeFileBase(clipName.replace(/\.[^./]+$/, ""));
	return `${base} transcript.txt`;
}
