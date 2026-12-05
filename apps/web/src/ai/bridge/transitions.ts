/**
 * The main track's transitions as an agent reads them: the clip each one follows,
 * its preset, and times in seconds. Pure and dependency-free so the bridge can
 * answer the read-only list_transitions tool without touching the editor.
 *
 * Only clips with a transition out are reported, in timeline order. Each entry is
 * a fresh object and the input array is copied before sorting, never reordered.
 */
const TICKS_PER_SECOND = 120_000;

function toSeconds({ ticks }: { ticks: number }): number {
	return Math.round((ticks / TICKS_PER_SECOND) * 1000) / 1000;
}

export function transitionsForAgent({
	elements,
}: {
	elements: readonly {
		id: string;
		startTime: number;
		duration: number;
		transitionOut?: {
			presetId: string;
			duration: number;
			isOverlap: boolean;
		};
	}[];
}): {
	afterClipId: string;
	presetId: string;
	atSeconds: number;
	durationSeconds: number;
	overlap: boolean;
}[] {
	const transitions: {
		afterClipId: string;
		presetId: string;
		atSeconds: number;
		durationSeconds: number;
		overlap: boolean;
	}[] = [];
	for (const element of [...elements].sort(
		(a, b) => a.startTime - b.startTime,
	)) {
		const transition = element.transitionOut;
		if (!transition) continue;
		transitions.push({
			afterClipId: element.id,
			presetId: transition.presetId,
			atSeconds: toSeconds({ ticks: element.startTime + element.duration }),
			durationSeconds: toSeconds({ ticks: transition.duration }),
			overlap: transition.isOverlap,
		});
	}
	return transitions;
}
