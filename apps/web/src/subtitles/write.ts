import type { SceneTracks, TextTrack } from "@/timeline/types";

/** MediaTime ticks per second. Kept local so this module never imports wasm. */
const TICKS_PER_SECOND = 120_000;

const CAPTION_NAME_PATTERN = /^Caption \d+$/;

const MIN_CUE_DURATION_SECONDS = 0.001;

const VTT_ESCAPES: Record<string, string> = {
	"&": "&amp;",
	"<": "&lt;",
	">": "&gt;",
};

export interface CaptionLine {
	start: number;
	end: number;
	text: string;
}

function captionCountOf({ track }: { track: TextTrack }): number {
	return track.elements.filter((element) =>
		CAPTION_NAME_PATTERN.test(element.name),
	).length;
}

/**
 * The caption track: the first text track mostly made of "Caption n" elements,
 * otherwise the text track with the most elements.
 */
function selectCaptionTrack({
	tracks,
}: {
	tracks: SceneTracks;
}): TextTrack | null {
	const textTracks = tracks.overlay.filter(
		(track): track is TextTrack => track.type === "text",
	);
	const namedCaptionTrack = textTracks.find(
		(track) =>
			track.elements.length > 0 &&
			captionCountOf({ track }) > track.elements.length / 2,
	);
	if (namedCaptionTrack) return namedCaptionTrack;

	let largest: TextTrack | null = null;
	for (const track of textTracks) {
		if (!largest || track.elements.length > largest.elements.length) {
			largest = track;
		}
	}
	return largest;
}

/** Caption cues of the scene's caption track, in seconds, ordered by start. */
export function captionLinesFromTracks({
	tracks,
}: {
	tracks: SceneTracks;
}): CaptionLine[] {
	const track = selectCaptionTrack({ tracks });
	if (!track) return [];

	const lines: CaptionLine[] = [];
	for (const element of track.elements) {
		if (element.hidden) continue;
		const text = String(element.params.content ?? "").trim();
		if (!text) continue;
		lines.push({
			start: element.startTime / TICKS_PER_SECOND,
			end: (element.startTime + element.duration) / TICKS_PER_SECOND,
			text,
		});
	}

	return lines.sort((a, b) => a.start - b.start);
}

/** Nearest whole millisecond, never negative. */
function toMilliseconds({ seconds }: { seconds: number }): number {
	if (!Number.isFinite(seconds) || seconds <= 0) return 0;
	return Math.round(seconds * 1000);
}

function splitMilliseconds({ milliseconds }: { milliseconds: number }): {
	hours: string;
	minutes: string;
	seconds: string;
	remainder: string;
} {
	const hours = Math.floor(milliseconds / 3_600_000);
	const minutes = Math.floor((milliseconds % 3_600_000) / 60_000);
	const seconds = Math.floor((milliseconds % 60_000) / 1000);
	const remainder = milliseconds % 1000;
	return {
		hours: String(hours).padStart(2, "0"),
		minutes: String(minutes).padStart(2, "0"),
		seconds: String(seconds).padStart(2, "0"),
		remainder: String(remainder).padStart(3, "0"),
	};
}

export function formatSrtTime({ seconds }: { seconds: number }): string {
	const parts = splitMilliseconds({
		milliseconds: toMilliseconds({ seconds }),
	});
	return `${parts.hours}:${parts.minutes}:${parts.seconds},${parts.remainder}`;
}

export function formatVttTime({ seconds }: { seconds: number }): string {
	const parts = splitMilliseconds({
		milliseconds: toMilliseconds({ seconds }),
	});
	return `${parts.hours}:${parts.minutes}:${parts.seconds}.${parts.remainder}`;
}

/** A zero-length cue would be dropped by players; give it the minimum length. */
function cueEnd({ line }: { line: CaptionLine }): number {
	if (line.end > line.start) return line.end;
	return line.start + MIN_CUE_DURATION_SECONDS;
}

function escapeVttText({ text }: { text: string }): string {
	return text.replace(
		/[&<>]/g,
		(character) => VTT_ESCAPES[character] ?? character,
	);
}

/** Cue texts as plain lines, ordered by start, trimmed, blanks dropped. */
export function writePlainText({ lines }: { lines: CaptionLine[] }): string {
	return lines
		.slice()
		.sort((a, b) => a.start - b.start)
		.map((line) => line.text.trim())
		.filter((text) => text.length > 0)
		.join("\n");
}

/** The download name for a plain-text caption list, always ending in -captions.txt. */
export function captionsTextFileName({ base }: { base: string }): string {
	return base.length === 0 ? "captions.txt" : `${base}-captions.txt`;
}

export function writeSrt({ lines }: { lines: CaptionLine[] }): string {
	return lines
		.map(
			(line, index) =>
				`${index + 1}\n${formatSrtTime({ seconds: line.start })} --> ${formatSrtTime(
					{ seconds: cueEnd({ line }) },
				)}\n${line.text}\n`,
		)
		.join("\n");
}

export function writeVtt({ lines }: { lines: CaptionLine[] }): string {
	if (lines.length === 0) return "WEBVTT\n";

	const blocks = lines.map(
		(line) =>
			`${formatVttTime({ seconds: line.start })} --> ${formatVttTime({
				seconds: cueEnd({ line }),
			})}\n${escapeVttText({ text: line.text })}\n`,
	);

	return `WEBVTT\n\n${blocks.join("\n")}`;
}
