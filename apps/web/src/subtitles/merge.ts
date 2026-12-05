export interface CaptionMergePlan {
	trackId: string;
	keepElementId: string;
	content: string;
	duration: number;
	removeElementIds: string[];
}

interface MergeElement {
	id: string;
	type: string;
	startTime: number;
	duration: number;
	params?: Record<string, unknown>;
}

interface MergeTrack {
	id: string;
	elements: ReadonlyArray<MergeElement>;
}

export interface MergeSelection {
	trackId: string;
	elementId: string;
}

function elementEnd(element: MergeElement): number {
	return element.startTime + element.duration;
}

function readContent(element: MergeElement): string {
	const content = element.params?.content;
	if (content === undefined || content === null) {
		return "";
	}
	return String(content).trim();
}

/**
 * Works out how to collapse several selected text clips into a single clip.
 * Returns null when the selection cannot be merged safely.
 */
export function planCaptionMerge({
	tracks,
	selected,
}: {
	tracks: ReadonlyArray<MergeTrack>;
	selected: ReadonlyArray<MergeSelection>;
}): CaptionMergePlan | null {
	if (selected.length < 2) {
		return null;
	}

	const trackId = selected[0]?.trackId;
	if (trackId === undefined) {
		return null;
	}
	if (selected.some((item) => item.trackId !== trackId)) {
		return null;
	}

	const track = tracks.find((candidate) => candidate.id === trackId);
	if (!track) {
		return null;
	}

	const selectedIds = new Set(selected.map((item) => item.elementId));
	const selectedElements: MergeElement[] = [];
	for (const item of selected) {
		const element = track.elements.find(
			(candidate) => candidate.id === item.elementId,
		);
		if (!element || element.type !== "text") {
			return null;
		}
		selectedElements.push(element);
	}

	const ordered = [...selectedElements].sort(
		(a, b) => a.startTime - b.startTime,
	);
	const first = ordered[0];
	if (!first) {
		return null;
	}

	const lastEnd = ordered.reduce(
		(maxEnd, element) => Math.max(maxEnd, elementEnd(element)),
		elementEnd(first),
	);

	const blocked = track.elements.some(
		(element) =>
			!selectedIds.has(element.id) &&
			element.startTime < lastEnd &&
			elementEnd(element) > first.startTime,
	);
	if (blocked) {
		return null;
	}

	const content = ordered
		.map(readContent)
		.filter((text) => text.length > 0)
		.join(" ");

	return {
		trackId,
		keepElementId: first.id,
		content,
		duration: lastEnd - first.startTime,
		removeElementIds: ordered
			.filter((element) => element.id !== first.id)
			.map((element) => element.id),
	};
}
