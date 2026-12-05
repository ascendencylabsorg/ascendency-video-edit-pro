interface TrackSource {
	id: string;
	elements: ReadonlyArray<{ id: string; params?: Record<string, unknown> }>;
}

interface ContentPatchSource {
	trackId: string;
	elementId: string;
	content: string;
}

interface ContentUpdate {
	trackId: string;
	elementId: string;
	patch: { params: Record<string, unknown> };
}

export function clampCurrent({
	current,
	total,
}: {
	current: number;
	total: number;
}): number {
	if (total === 0) {
		return 0;
	}
	return Math.min(Math.max(current, 0), total - 1);
}

export function buildContentUpdates({
	tracks,
	patches,
}: {
	tracks: ReadonlyArray<TrackSource>;
	patches: ReadonlyArray<ContentPatchSource>;
}): ContentUpdate[] {
	const updates: ContentUpdate[] = [];

	for (const patch of patches) {
		const track = tracks.find((candidate) => candidate.id === patch.trackId);
		if (!track) {
			continue;
		}

		const element = track.elements.find(
			(candidate) => candidate.id === patch.elementId,
		);
		if (!element) {
			continue;
		}

		updates.push({
			trackId: patch.trackId,
			elementId: patch.elementId,
			patch: { params: { ...element.params, content: patch.content } },
		});
	}

	return updates;
}
