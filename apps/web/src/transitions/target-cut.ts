/* eslint-disable opencut/prefer-object-params -- the signature is part of this order's contract. */
import type { MediaTime } from "@/wasm";
import { type MainClip, transitionWindows } from "./render-plan";
import { areAdjacent } from "./rules";

/** MediaTime is a plain integer at runtime; the brand only guards writes. */
function ticks(value: number): MediaTime {
	// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- MediaTime is a plain number at runtime.
	return value as MediaTime;
}

/** Clips in timeline order without touching the caller's array. */
function orderedClips(mainElements: readonly MainClip[]): MainClip[] {
	return [...mainElements].sort((a, b) => {
		if (a.startTime !== b.startTime) return a.startTime - b.startTime;
		if (a.id === b.id) return 0;
		return a.id < b.id ? -1 : 1;
	});
}

/** Where the cut sits, the same way the render plan places its window. */
function cutTime(clip: MainClip): MediaTime {
	const end = clip.startTime + clip.duration;
	const transition = clip.transitionOut;
	return ticks(
		transition?.isOverlap ? end - Math.floor(transition.duration / 2) : end,
	);
}

interface CandidateCut {
	elementId: string;
	cut: MediaTime;
	index: number;
}

/**
 * The clip whose transition out the playhead is targeting: the transition
 * already under it, else the cut nearest to it. Ties go to the earlier cut.
 */
export function findTargetCut(
	mainElements: readonly MainClip[],
	t: number,
): { elementId: string } | null {
	for (const window of transitionWindows(mainElements)) {
		if (t >= window.start && t < window.end) {
			return { elementId: window.fromId };
		}
	}

	const clips = orderedClips(mainElements);
	const candidates: CandidateCut[] = [];
	for (let index = 0; index < clips.length - 1; index++) {
		const from = clips[index];
		const to = clips[index + 1];
		if (!from || !to) continue;
		if (!areAdjacent(from, to, from.transitionOut)) continue;

		candidates.push({ elementId: from.id, cut: cutTime(from), index });
	}

	candidates.sort((a, b) => a.cut - b.cut || a.index - b.index);

	let nearest: { elementId: string; distance: number } | null = null;
	for (const candidate of candidates) {
		const distance = Math.abs(candidate.cut - t);
		if (nearest && distance >= nearest.distance) continue;
		nearest = { elementId: candidate.elementId, distance };
	}

	return nearest ? { elementId: nearest.elementId } : null;
}
