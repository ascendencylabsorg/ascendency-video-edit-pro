export interface TextClipRef {
	trackId: string;
	elementId: string;
	startTime: number;
	content: string;
}

export interface TextMatch {
	trackId: string;
	elementId: string;
	/** Character offset inside the clip's content. */
	index: number;
	length: number;
}

interface TextClipSourceTrack {
	id: string;
	type: string;
	elements: ReadonlyArray<{
		id: string;
		type: string;
		startTime: number;
		params?: Record<string, unknown>;
	}>;
}

interface OrderedTextClipRef extends TextClipRef {
	trackIndex: number;
	elementIndex: number;
}

interface ContentPatch {
	trackId: string;
	elementId: string;
	content: string;
}

function findClip({
	clips,
	match,
}: {
	clips: TextClipRef[];
	match: TextMatch;
}): TextClipRef | undefined {
	return clips.find(
		(clip) =>
			clip.trackId === match.trackId && clip.elementId === match.elementId,
	);
}

function matchIndexesInContent({
	content,
	needle,
}: {
	content: string;
	needle: string;
}): number[] {
	const haystack = content.toLocaleLowerCase();
	const indexes: number[] = [];
	let from = 0;

	while (from <= haystack.length - needle.length) {
		const index = haystack.indexOf(needle, from);
		if (index === -1) {
			break;
		}

		indexes.push(index);
		from = index + Math.max(needle.length, 1);
	}

	return indexes;
}

export function collectTextClips({
	tracks,
}: {
	tracks: ReadonlyArray<TextClipSourceTrack>;
}): TextClipRef[] {
	const ordered: OrderedTextClipRef[] = [];

	tracks.forEach((track, trackIndex) => {
		if (track.type !== "text") {
			return;
		}

		track.elements.forEach((element, elementIndex) => {
			if (element.type !== "text") {
				return;
			}

			const content = element.params?.content;
			if (typeof content !== "string") {
				return;
			}

			ordered.push({
				trackId: track.id,
				elementId: element.id,
				startTime: element.startTime,
				content,
				trackIndex,
				elementIndex,
			});
		});
	});

	ordered.sort((a, b) => {
		if (a.startTime !== b.startTime) {
			return a.startTime - b.startTime;
		}
		if (a.trackIndex !== b.trackIndex) {
			return a.trackIndex - b.trackIndex;
		}
		return a.elementIndex - b.elementIndex;
	});

	return ordered.map(({ trackId, elementId, startTime, content }) => ({
		trackId,
		elementId,
		startTime,
		content,
	}));
}

export function findMatches({
	clips,
	query,
}: {
	clips: TextClipRef[];
	query: string;
}): TextMatch[] {
	if (query.length === 0) {
		return [];
	}

	const needle = query.toLocaleLowerCase();
	const matches: TextMatch[] = [];

	for (const clip of clips) {
		for (const index of matchIndexesInContent({
			content: clip.content,
			needle,
		})) {
			matches.push({
				trackId: clip.trackId,
				elementId: clip.elementId,
				index,
				length: query.length,
			});
		}
	}

	return matches;
}

export function replaceMatch({
	clips,
	matches,
	current,
	replacement,
}: {
	clips: TextClipRef[];
	matches: TextMatch[];
	current: number;
	replacement: string;
}): ContentPatch | null {
	const match = matches[current];
	if (!match) {
		return null;
	}

	const clip = findClip({ clips, match });
	if (!clip) {
		return null;
	}

	return {
		trackId: clip.trackId,
		elementId: clip.elementId,
		content:
			clip.content.slice(0, match.index) +
			replacement +
			clip.content.slice(match.index + match.length),
	};
}

export function replaceAll({
	clips,
	query,
	replacement,
}: {
	clips: TextClipRef[];
	query: string;
	replacement: string;
}): ContentPatch[] {
	if (query.length === 0) {
		return [];
	}

	const needle = query.toLocaleLowerCase();
	const patches: ContentPatch[] = [];

	for (const clip of clips) {
		const indexes = matchIndexesInContent({
			content: clip.content,
			needle,
		});
		if (indexes.length === 0) {
			continue;
		}

		let content = "";
		let cursor = 0;
		for (const index of indexes) {
			content += clip.content.slice(cursor, index) + replacement;
			cursor = index + query.length;
		}
		content += clip.content.slice(cursor);

		if (content !== clip.content) {
			patches.push({
				trackId: clip.trackId,
				elementId: clip.elementId,
				content,
			});
		}
	}

	return patches;
}

export function matchCounter({
	current,
	total,
}: {
	current: number;
	total: number;
}): string {
	if (total === 0) {
		return "0/0";
	}
	return `${current + 1}/${total}`;
}

export function stepMatch({
	current,
	total,
	direction,
}: {
	current: number;
	total: number;
	direction: 1 | -1;
}): number {
	if (total === 0) {
		return 0;
	}
	return (((current + direction) % total) + total) % total;
}
