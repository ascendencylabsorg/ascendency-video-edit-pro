import { getSourceSpanAtClipTime } from "@/retime";
import type { SceneTracks, TimelineElement } from "@/timeline/types";
import { mediaTime, mediaTimeFromSeconds, roundMediaTime, type MediaTime } from "@/wasm";
import type { EditOperation } from "./operations";
import { sliceAnimations } from "./cut-animations";
import { fingerprint } from "./revision";
import { stageAudioJoin } from "./audio-joins";

export interface CutSpan { start: MediaTime; end: MediaTime; audioCrossfadeSeconds?: number }

/** Original-timeline intervals form a union: overlaps/duplicates must never remove time twice. */
export function cutSpans({ operations }: { operations: readonly EditOperation[] }): CutSpan[] {
	const cuts = operations.flatMap((operation) => operation.kind === "cut_range" ? [{
		start: mediaTimeFromSeconds({ seconds: operation.startSeconds }),
		end: mediaTimeFromSeconds({ seconds: operation.endSeconds }),
		audioCrossfadeSeconds: operation.audioCrossfadeSeconds ?? 0.03,
	}] : []).sort((a, b) => a.start - b.start);
	const merged: CutSpan[] = [];
	for (const cut of cuts) {
		const previous = merged.at(-1);
		if (previous && cut.start <= previous.end) {
			merged[merged.length - 1] = { start: previous.start, end: mediaTime({ ticks: Math.max(previous.end, cut.end) }), audioCrossfadeSeconds: Math.max(previous.audioCrossfadeSeconds ?? 0.03, cut.audioCrossfadeSeconds ?? 0.03) };
		} else merged.push(cut);
	}
	return merged.reverse();
}

export function fragment<T extends TimelineElement>({
	element, start, end, shift, id,
}: { element: T; start: MediaTime; end: MediaTime; shift: MediaTime; id: string }): T {
	const retime = "retime" in element ? element.retime : undefined;
	const sourceAt = ({ time }: { time: MediaTime }) => roundMediaTime({ time: getSourceSpanAtClipTime({ clipTime: time, retime }) });
	const trimmedStart = sourceAt({ time: start });
	const trimmedEnd = sourceAt({ time: element.duration }) - sourceAt({ time: end });
	return {
		...element, id,
		startTime: mediaTime({ ticks: element.startTime + start - shift }),
		duration: mediaTime({ ticks: end - start }),
		trimStart: mediaTime({ ticks: element.trimStart + trimmedStart }),
		trimEnd: mediaTime({ ticks: element.trimEnd + trimmedEnd }),
		animations: sliceAnimations({ animations: element.animations, start, end, duration: element.duration, identity: id }),
	};
}

/** Ripple every track; preserve source trims, retime and the evaluated curves on both surviving fragments. */
export function stageCut({ tracks, cut }: { tracks: SceneTracks; cut: CutSpan }): SceneTracks {
	const length = mediaTime({ ticks: cut.end - cut.start });
	const zero = mediaTime({ ticks: 0 });
	const usedIds = new Set([tracks.main, ...tracks.overlay, ...tracks.audio].flatMap((track) => track.elements.map((element) => element.id)));
	const cutElements = <T extends TimelineElement>({ elements }: { elements: T[] }): T[] => elements.flatMap((element) => {
		const end = element.startTime + element.duration;
		if (end <= cut.start) return [element];
		if (element.startTime >= cut.end) return [{ ...element, startTime: mediaTime({ ticks: element.startTime - length }) }];
		const leftEnd = mediaTime({ ticks: Math.max(0, cut.start - element.startTime) });
		const rightStart = mediaTime({ ticks: Math.min(element.duration, cut.end - element.startTime) });
		const result: T[] = [];
		if (leftEnd > 0) result.push(fragment({ element, start: zero, end: leftEnd, shift: zero, id: element.id }));
		if (rightStart < element.duration) {
			let id = element.id;
			if (leftEnd > 0) {
				const base = `cut_${fingerprint(`${element.id}:${cut.start}:${cut.end}`)}`;
				id = base;
				let suffix = 1;
				while (usedIds.has(id)) id = `${base}_${suffix++}`;
				usedIds.add(id);
			}
			result.push(fragment({ element, start: rightStart, end: element.duration, shift: length, id }));
		}
		return result;
	});
	const after: SceneTracks = {
		main: { ...tracks.main, elements: cutElements({ elements: tracks.main.elements }) },
		overlay: tracks.overlay.map((track) => {
			switch (track.type) {
				case "video": return { ...track, elements: cutElements({ elements: track.elements }) };
				case "text": return { ...track, elements: cutElements({ elements: track.elements }) };
				case "graphic": return { ...track, elements: cutElements({ elements: track.elements }) };
				case "effect": return { ...track, elements: cutElements({ elements: track.elements }) };
			}
		}),
		audio: tracks.audio.map((track) => ({ ...track, elements: cutElements({ elements: track.elements }) })),
	};
	return stageAudioJoin({ tracks: after, time: cut.start, seconds: cut.audioCrossfadeSeconds ?? 0.03 });
}
