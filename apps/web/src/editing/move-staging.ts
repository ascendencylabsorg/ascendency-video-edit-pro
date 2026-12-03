import type { SceneTracks, TimelineElement } from "@/timeline/types";
import { mediaTime, mediaTimeFromSeconds, type MediaTime } from "@/wasm";
import { cutSpans, fragment, type CutSpan } from "./cut-staging";
import type { EditOperation } from "./operations";
import { fingerprint } from "./revision";
import { StagingError } from "./stage";
import { stageAudioJoin } from "./audio-joins";

interface MappedSpan extends CutSpan { destination: MediaTime; joinFadeSeconds?: number }

/**
 * Keep original coordinates on each piece while permuting playback order. Insert before the original destination
 * boundary; a destination within [start,end] is a no-op. Later moves gather their original range in its current
 * playback order. Cuts remove their original union after every move, even when that material is now elsewhere.
 */
function timelineMap({ operations, duration }: { operations: readonly EditOperation[]; duration: MediaTime }): MappedSpan[] {
	const moves = operations.filter((operation) => operation.kind === "move_range");
	const cuts = cutSpans({ operations });
	const boundaries = new Set<MediaTime>([mediaTime({ ticks: 0 }), duration]);
	for (const move of moves) {
		for (const seconds of [move.startSeconds, move.endSeconds, move.toSeconds]) {
			boundaries.add(mediaTimeFromSeconds({ seconds }));
		}
	}
	for (const cut of cuts) {
		boundaries.add(cut.start);
		boundaries.add(cut.end);
	}
	const sorted = [...boundaries].sort((a, b) => a - b);
	let spans: CutSpan[] = sorted.slice(0, -1).map((start, index) => ({ start, end: sorted[index + 1] }));
	for (const move of moves) {
		const start = mediaTimeFromSeconds({ seconds: move.startSeconds });
		const end = mediaTimeFromSeconds({ seconds: move.endSeconds });
		const to = mediaTimeFromSeconds({ seconds: move.toSeconds });
		if (to >= start && to <= end) continue;
		const inside = ({ span }: { span: CutSpan }) => span.start >= start && span.end <= end;
		const moved = spans.filter((span) => inside({ span }));
		const kept = spans.filter((span) => !inside({ span }));
		const anchor = kept.findIndex((span) => span.start === to);
		const index = anchor < 0 ? kept.length : anchor;
		spans = [...kept.slice(0, index), ...moved, ...kept.slice(index)];
	}
	const surviving: Array<CutSpan & { joinFadeSeconds?: number }> = [];
	let removedFade: number | undefined;
	for (const span of spans) {
		const cut = cuts.find((candidate) => span.start >= candidate.start && span.end <= candidate.end);
		if (cut) removedFade = Math.max(removedFade ?? 0, cut.audioCrossfadeSeconds ?? 0.03);
		else {
			surviving.push({ ...span, ...(surviving.length && removedFade !== undefined ? { joinFadeSeconds: removedFade } : {}) });
			removedFade = undefined;
		}
	}
	// Cancelled/no-op moves must not split unchanged elements or rewrite their animation keys.
	const joined: typeof surviving = [];
	for (const span of surviving) {
		const previous = joined.at(-1);
		if (previous?.end === span.start && span.joinFadeSeconds === undefined) joined[joined.length - 1] = { ...previous, end: span.end };
		else joined.push(span);
	}
	let destination = mediaTime({ ticks: 0 });
	return joined.map((span) => {
		const mapped = { ...span, destination };
		destination = mediaTime({ ticks: destination + span.end - span.start });
		return mapped;
	});
}

/** One shared split path preserves the cut operation's source trims, retime and animation evaluation. */
export function stageMovesAndCuts({
	tracks, operations,
}: { tracks: SceneTracks; operations: readonly EditOperation[] }): SceneTracks {
	const elements = [tracks.main, ...tracks.overlay, ...tracks.audio].flatMap<TimelineElement>((track) => track.elements);
	const duration = mediaTime({ ticks: elements.reduce((end, element) => Math.max(end, element.startTime + element.duration), 0) });
	const map = timelineMap({ operations, duration });
	const usedIds = new Set(elements.map((element) => element.id));
	const moveElements = <T extends TimelineElement>({ elements }: { elements: T[] }): T[] => elements.flatMap((element) => {
		const pieces = map.flatMap((span) => {
			const start = mediaTime({ ticks: Math.max(element.startTime, span.start) });
			const end = mediaTime({ ticks: Math.min(element.startTime + element.duration, span.end) });
			return end > start ? [{ start, end, destination: mediaTime({ ticks: span.destination + start - span.start }) }] : [];
		});
		const firstSourceStart = Math.min(...pieces.map((piece) => piece.start));
		return pieces.map((piece) => {
			// A whole element only changes position; leave its curves and source fields byte-for-byte intact.
			if (piece.start === element.startTime && piece.end === element.startTime + element.duration) {
				return piece.destination === element.startTime ? element : { ...element, startTime: piece.destination };
			}
			let id = element.id;
			if (piece.start !== firstSourceStart) {
				const base = `move_${fingerprint(`${element.id}:${piece.start}:${piece.end}`)}`;
				id = base;
				let suffix = 1;
				while (usedIds.has(id)) id = `${base}_${suffix++}`;
				usedIds.add(id);
			}
			return fragment({
				element, id,
				start: mediaTime({ ticks: piece.start - element.startTime }),
				end: mediaTime({ ticks: piece.end - element.startTime }),
				shift: mediaTime({ ticks: piece.start - piece.destination }),
			});
		});
	});
	const after: SceneTracks = {
		main: { ...tracks.main, elements: moveElements({ elements: tracks.main.elements }) },
		overlay: tracks.overlay.map((track) => {
			switch (track.type) {
				case "video": return { ...track, elements: moveElements({ elements: track.elements }) };
				case "text": return { ...track, elements: moveElements({ elements: track.elements }) };
				case "graphic": return { ...track, elements: moveElements({ elements: track.elements }) };
				case "effect": return { ...track, elements: moveElements({ elements: track.elements }) };
			}
		}),
		audio: tracks.audio.map((track) => ({ ...track, elements: moveElements({ elements: track.elements }) })),
	};
	const expectedEnd = map.reduce((end, span) => end + span.end - span.start, 0);
	const actualEnd = [after.main, ...after.overlay, ...after.audio]
		.flatMap((track) => track.elements.map((element) => element.startTime + element.duration))
		.reduce((end, time) => Math.max(end, time), 0);
	// SceneTracks has no independent duration field: silently dropping a trailing gap would shorten the film.
	if (actualEnd !== expectedEnd) {
		throw new StagingError({
			operationIndex: operations.findIndex((operation) => operation.kind === "move_range"),
			message: "This plan would leave a trailing gap on every track; the timeline cannot retain that empty duration",
		});
	}
	// Mark joins in the permuted order before removing cut pieces; a moved cut need not have its original neighbours.
	return map.reduce((current, span) => span.joinFadeSeconds !== undefined
		? stageAudioJoin({ tracks: current, time: span.destination, seconds: span.joinFadeSeconds })
		: current, after);
}
