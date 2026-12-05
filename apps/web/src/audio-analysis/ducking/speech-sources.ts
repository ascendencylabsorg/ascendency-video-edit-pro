/**
 * Finds the clips whose speech should lower a music clip.
 *
 * Order D15 can plan a ducking envelope from speech detected in other clips,
 * but it needs to know which clips those are. This walks the scene's tracks and
 * keeps every audio or video element that plays under the music element and is
 * actually audible, so a muted clip or a muted track never triggers a duck.
 *
 * Pure: no Web Audio, no keyframes, no store.
 */
import type { AudioElement, SceneTracks, VideoElement } from "@/timeline";
import type { ClipTiming } from "./from-clips";

interface SpeechCandidate {
	trackId: string;
	element: AudioElement | VideoElement;
}

/**
 * Type predicate, so the positional subject the language requires is allowed
 * (AGENTS.md carves type predicates out of `opencut/prefer-object-params`).
 */
const isAudibleElement = (
	element: { type: string },
): element is AudioElement | VideoElement =>
	element.type === "audio" || element.type === "video";

/**
 * Every audible clip that overlaps the music clip, sorted by start time.
 *
 * The music element is located first so its window is known; nothing else is
 * special-cased, so a second music clip on the same track still counts.
 */
export function speechCandidates({
	tracks,
	musicTrackId,
	musicElementId,
}: {
	tracks: SceneTracks;
	musicTrackId: string;
	musicElementId: string;
}): SpeechCandidate[] {
	const allTracks = [tracks.main, ...tracks.overlay, ...tracks.audio];
	const musicElement = allTracks
		.find((track) => track.id === musicTrackId)
		?.elements.find((element) => element.id === musicElementId);
	if (!musicElement) return [];

	const musicStart = musicElement.startTime;
	const musicEnd = musicElement.startTime + musicElement.duration;

	const candidates: SpeechCandidate[] = [];

	for (const track of allTracks) {
		// Only video and audio tracks carry a mute switch.
		if ("muted" in track && track.muted) continue;

		for (const element of track.elements) {
			if (element.id === musicElementId) continue;
			if (!isAudibleElement(element)) continue;
			if (element.params.muted === true) continue;

			// Half-open overlap: [start, start + duration) against the music clip.
			if (element.startTime >= musicEnd) continue;
			if (element.startTime + element.duration <= musicStart) continue;

			candidates.push({ trackId: track.id, element });
		}
	}

	return candidates.sort(
		(left, right) => left.element.startTime - right.element.startTime,
	);
}

/** The ticks a clip occupies, in the shape the ducking planner expects. */
export function clipTimingOf({
	element,
}: {
	element: {
		startTime: number;
		duration: number;
		trimStart: number;
		retime?: { rate?: number };
	};
}): ClipTiming {
	return {
		startTime: element.startTime,
		duration: element.duration,
		trimStart: element.trimStart,
		rate: element.retime?.rate,
	};
}
