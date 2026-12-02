import type { TranscriptionSegment, TranscriptWord } from "./types";

/** Real word timings only: phrase-only segments cannot supply word boundaries. */
export function transcriptWords({
	segments,
}: {
	segments: TranscriptionSegment[];
}): TranscriptWord[] {
	return segments
		.flatMap((segment, segmentIndex) =>
			(segment.words ?? []).map((word) => ({ ...word, segmentIndex })),
		)
		.sort((a, b) => a.start - b.start);
}
