/**
 * Transcript lines as caption cues on the timeline.
 *
 * The transcript carries SOURCE seconds of the clip's media; a caption track
 * needs TIMELINE seconds. `wordTimelineTicks` does that mapping, and the
 * existing line breaker decides where each caption starts and ends.
 *
 * Pure: no DOM, no store, no editor — just arithmetic.
 */

import type { SubtitleCue } from "@/subtitles/types";
import { wordTimelineTicks } from "./seek";
import { transcriptToCaptionLines } from "./text-export";

/** Ticks per second of timeline time. */
const TICKS_PER_SECOND = 120_000;

/**
 * The kept words as caption cues in timeline seconds, ready for
 * `insertCaptionChunksAsTextTrack`. Lines trimmed away before the clip are
 * dropped; a line running past the clip end stops at the clip end.
 */
export function transcriptCaptionCues({
	words,
	deleted,
	element,
}: {
	words: { text: string; start: number; end: number }[];
	deleted?: ReadonlySet<number>;
	element: {
		startTime: number;
		duration: number;
		trimStart: number;
		retime?: { rate?: number };
	};
}): SubtitleCue[] {
	const lines = transcriptToCaptionLines({ words, deleted });
	const cues: SubtitleCue[] = [];

	for (const line of lines) {
		const startTicks = wordTimelineTicks({ seconds: line.start, element });
		if (startTicks === null) continue;

		const endTicks =
			wordTimelineTicks({ seconds: line.end, element }) ??
			element.startTime + element.duration;
		if (endTicks <= startTicks) continue;

		cues.push({
			text: line.text,
			startTime: startTicks / TICKS_PER_SECOND,
			duration: (endTicks - startTicks) / TICKS_PER_SECOND,
		});
	}

	return cues;
}
