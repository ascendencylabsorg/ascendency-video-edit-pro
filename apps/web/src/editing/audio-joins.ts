import { resolveNumberAtTime } from "@/animation/values";
import { getSourceSpanAtClipTime } from "@/retime";
import { getElementVolume, type AudioCapableElement } from "@/timeline/audio-state";
import type { AudioElement, SceneTracks, TimelineElement, TimelineTrack } from "@/timeline/types";
import { mediaTime, TICKS_PER_SECOND } from "@/wasm";
import { stageAudioFades } from "./audio-staging";
import { fingerprint } from "./revision";

function audible({ element }: { element: TimelineElement }): AudioCapableElement | null {
	return element.params.muted !== true && (element.type === "audio" || (element.type === "video" && element.isSourceAudioEnabled !== false)) ? element : null;
}

/**
 * Keep picture timing exact. Continue the outgoing source handle on a detached audio track while the incoming
 * clip fades up. Where no source handle exists, use short edge fades rather than inventing audio samples.
 */
export function stageAudioJoin({ tracks, time, seconds }: { tracks: SceneTracks; time: number; seconds: number }): SceneTracks {
	if (seconds <= 0) return tracks;
	const replacements = new Map<string, TimelineElement>();
	const tails: AudioElement[] = [];
	const all = [tracks.main, ...tracks.overlay, ...tracks.audio];
	const usedIds = new Set(all.flatMap((track) => track.elements.map((element) => element.id)));
	for (const track of all) {
		if ("muted" in track && track.muted) continue;
		const candidates = track.elements.flatMap((element) => { const audio = audible({ element }); return audio ? [audio] : []; });
		const lefts = candidates.filter((element) => element.startTime + element.duration === time);
		const rights = candidates.filter((element) => element.startTime === time);
		const paired = new Set<string>();
		for (const incoming of rights) {
			if (!audible({ element: incoming })) continue;
			const sourceKey = "mediaId" in incoming ? incoming.mediaId : incoming.sourceUrl;
			const available = lefts.filter((element) => !paired.has(element.id));
			const outgoing = available.find((element) => ("mediaId" in element ? element.mediaId : element.sourceUrl) === sourceKey) ?? available[0];
			if (!outgoing) continue;
			paired.add(outgoing.id);
			const rate = outgoing.retime?.rate ?? 1;
			const requested = Math.min(seconds * TICKS_PER_SECOND, incoming.duration, outgoing.duration);
			const overlap = Math.floor(Math.min(requested, outgoing.trimEnd / rate));
			if (overlap < 1 || outgoing.protection?.locks.audio) {
				const edgeSeconds = requested / (2 * TICKS_PER_SECOND);
				replacements.set(outgoing.id, stageAudioFades({ element: outgoing, fadeOutSeconds: edgeSeconds }));
				replacements.set(incoming.id, stageAudioFades({ element: incoming, fadeInSeconds: edgeSeconds }));
				continue;
			}
			const sourceOffset = Math.round(getSourceSpanAtClipTime({ clipTime: outgoing.duration, retime: outgoing.retime }));
			const sourceLength = Math.round(getSourceSpanAtClipTime({ clipTime: mediaTime({ ticks: overlap }), retime: outgoing.retime }));
			const baseId = `join_${fingerprint(`${outgoing.id}:${incoming.id}:${time}:${overlap}`)}`;
			let id = baseId;
			let suffix = 1;
			while (usedIds.has(id)) id = `${baseId}_${suffix++}`;
			usedIds.add(id);
			const source = outgoing.type === "audio" && outgoing.sourceType === "library"
				? { sourceType: "library" as const, sourceUrl: outgoing.sourceUrl }
				: { sourceType: "upload" as const, mediaId: "mediaId" in outgoing ? outgoing.mediaId : "" };
			const tail: AudioElement = {
				...source, type: "audio", id, name: `${outgoing.name} — crossfade`, startTime: mediaTime({ ticks: time }),
				duration: mediaTime({ ticks: overlap }), trimStart: mediaTime({ ticks: outgoing.trimStart + sourceOffset }),
				trimEnd: mediaTime({ ticks: Math.max(0, outgoing.trimEnd - sourceLength) }), sourceDuration: outgoing.sourceDuration,
				retime: outgoing.retime, buffer: outgoing.type === "audio" ? outgoing.buffer : undefined,
				params: { volume: resolveNumberAtTime({ baseValue: getElementVolume({ element: outgoing }), animations: outgoing.animations, propertyPath: "volume", localTime: outgoing.duration }), muted: false },
			};
			tails.push(stageAudioFades({ element: tail, fadeOutSeconds: overlap / TICKS_PER_SECOND }));
			replacements.set(incoming.id, stageAudioFades({ element: incoming, fadeInSeconds: overlap / TICKS_PER_SECOND }));
		}
	}
	const replace = <T extends TimelineTrack>({ track }: { track: T }): T => ({ ...track,
		elements: track.elements.map((element) => replacements.get(element.id) ?? element),
	}) as T;
	const audio = tracks.audio.map((track) => replace({ track }));
	if (!tails.length) return { main: replace({ track: tracks.main }), overlay: tracks.overlay.map((track) => replace({ track })), audio };
	// Crossfade tails share one "Cut crossfades" track wherever they fit, instead of one new track per cut (a 24-cut
	// edit used to add 22 one-clip tracks and bury the timeline). A new track is made only if every existing one overlaps.
	const overlaps = ({ track }: { track: TimelineTrack }) => track.elements.some((element) => tails.some((tail) =>
		tail.startTime < element.startTime + element.duration && element.startTime < tail.startTime + tail.duration));
	const sharedIndex = audio.findIndex((track) => track.id.startsWith(CROSSFADE_TRACK_PREFIX) && !track.muted && !overlaps({ track }));
	if (sharedIndex >= 0) {
		const shared = audio[sharedIndex];
		const merged = { ...shared, elements: [...shared.elements, ...tails].sort((a, b) => a.startTime - b.startTime) };
		return {
			main: replace({ track: tracks.main }), overlay: tracks.overlay.map((track) => replace({ track })),
			audio: audio.map((track, index) => index === sharedIndex ? merged : track),
		};
	}
	const trackIds = new Set(all.map((track) => track.id));
	let tailTrackId = `${CROSSFADE_TRACK_PREFIX}${time}`;
	let suffix = 1;
	while (trackIds.has(tailTrackId)) tailTrackId = `${CROSSFADE_TRACK_PREFIX}${time}_${suffix++}`;
	return {
		main: replace({ track: tracks.main }), overlay: tracks.overlay.map((track) => replace({ track })),
		audio: [...audio, { id: tailTrackId, type: "audio" as const, name: "Cut crossfades", muted: false, elements: tails }],
	};
}

const CROSSFADE_TRACK_PREFIX = "audio_join_";
