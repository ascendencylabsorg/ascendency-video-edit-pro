import type { SceneTracks, TimelineElement } from "@/timeline/types";

/**
 * Every clip edge on the scene: each element's start and end, deduplicated and
 * ascending.
 *
 * Pure: no wasm imports, so this stays testable in bun.
 */
export function clipEdges({ tracks }: { tracks: SceneTracks }): number[] {
	const elements: TimelineElement[] = [
		...tracks.overlay,
		tracks.main,
		...tracks.audio,
	].flatMap((track) => [...track.elements]);
	const edges = elements.flatMap((element) => [
		element.startTime,
		element.startTime + element.duration,
	]);
	return Array.from(new Set(edges)).sort((a, b) => a - b);
}

/**
 * The clip edge to jump to from `time`.
 *
 * "next" finds the first edge after the playhead; "previous" finds the last
 * edge before it. Returns undefined when there is nothing in that direction.
 * Kdenlive / Shotcut's Up and Down keys jump clip edge to clip edge this way.
 */
export function clipEdgeJumpTarget({
	edges,
	time,
	direction,
}: {
	edges: readonly number[];
	time: number;
	direction: "previous" | "next";
}): number | undefined {
	const sorted = [...edges].sort((a, b) => a - b);

	if (direction === "next") {
		return sorted.find((edge) => edge > time);
	}

	for (let i = sorted.length - 1; i >= 0; i -= 1) {
		const edge = sorted[i];
		if (edge !== undefined && edge < time) return edge;
	}
	return undefined;
}
