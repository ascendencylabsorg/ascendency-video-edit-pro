/**
 * The person's current selection as an agent reads it: each clip's track and
 * element id, in the order they selected them. Pure and dependency-free so the
 * bridge can answer the read-only get_selection tool without touching the editor.
 *
 * Every clip is a fresh object so an agent can never mutate the selection, and a
 * clip selected twice is reported once, at its first position.
 */
import type { ElementRef } from "@/timeline/types";

export function selectionForAgent({ refs }: { refs: readonly ElementRef[] }): {
	count: number;
	clips: { trackId: string; elementId: string }[];
} {
	const seen = new Set<string>();
	const clips: { trackId: string; elementId: string }[] = [];
	for (const ref of refs) {
		const key = `${ref.trackId}\u0000${ref.elementId}`;
		if (seen.has(key)) continue;
		seen.add(key);
		clips.push({ trackId: ref.trackId, elementId: ref.elementId });
	}
	return { count: clips.length, clips };
}
