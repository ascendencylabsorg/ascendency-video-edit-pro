import type { MediaAsset } from "@/media/types";
import { buildElementFromMedia } from "@/timeline/element-utils";
import type { SceneTracks } from "@/timeline/types";
import { mediaTimeFromSeconds } from "@/wasm";
import type { InsertMediaOperation } from "./media-operation";
import { StagingError } from "./stage";
import { stageAudioFades } from "./audio-staging";

export interface StagingMedia {
	mediaAssets?: readonly MediaAsset[];
	libraryAssets?: ReadonlyMap<string, MediaAsset>;
}

export function resolveMediaSource({
	operation, mediaAssets = [], libraryAssets = new Map(),
}: { operation: InsertMediaOperation } & StagingMedia): MediaAsset | undefined {
	const source = operation.source;
	return "library" in source
		? libraryAssets.get(source.library)
		: mediaAssets.find((asset) => asset.id === source.assetId);
}

export function mediaInsertionProblem({
	tracks, operation, ...media
}: { tracks: SceneTracks; operation: InsertMediaOperation } & StagingMedia): string | null {
	const asset = resolveMediaSource({ operation, ...media });
	if (!asset) return "Media source is unavailable; prepare the library item or use an existing project asset";
	if (asset.type !== "image" && (!Number.isFinite(asset.duration) || (asset.duration ?? 0) <= 0)) return "Media source has no valid duration";
	const trim = operation.trimStartSeconds ?? 0;
	const duration = operation.durationSeconds ?? (asset.type === "image" ? 5 : (asset.duration ?? 0) - trim);
	if (duration < 0.001 || operation.startSeconds + duration > 86_400) return "Media must have positive duration and end within 86400 seconds";
	if (asset.type === "image" && trim > 0) return "Images cannot have a source trim";
	if (asset.type !== "image" && trim + duration > (asset.duration ?? 0) + 0.000001) return "Media trim and duration exceed the source";
	if ((operation.fadeInSeconds ?? 0) + (operation.fadeOutSeconds ?? 0) > duration) return "Audio fades must fit within the inserted duration";
	if (asset.type === "image" && [operation.volumeDb, operation.fadeInSeconds, operation.fadeOutSeconds].some((value) => value !== undefined)) return "Images do not have audio";
	if (asset.type === "audio" && (operation.position || operation.scale !== undefined)) return "Audio cannot have a position or scale";
	if (operation.track && operation.track !== "new") {
		const track = [...tracks.overlay, ...tracks.audio].find((candidate) => candidate.id === operation.track);
		if (!track || track.type !== (asset.type === "audio" ? "audio" : "video")) return "Media requires a compatible audio or overlay video track";
	}
	return null;
}

/** Pure staging uses prepared media only; no fetching, decoding, IDs from randomness, or live writes. */
export function stageInsertMedia({
	tracks, operation, index, canvas, ...media
}: {
	tracks: SceneTracks;
	operation: InsertMediaOperation;
	index: number;
	canvas: { width: number; height: number };
} & StagingMedia): SceneTracks {
	const problem = mediaInsertionProblem({ tracks, operation, ...media });
	const asset = resolveMediaSource({ operation, ...media });
	if (problem || !asset) throw new StagingError({ operationIndex: index, message: problem ?? "Media source unavailable" });
	const existingIds = new Set([tracks.main, ...tracks.overlay, ...tracks.audio].flatMap((track) => [track.id, ...track.elements.map((element) => element.id)]));
	const allocate = ({ prefix }: { prefix: string }) => {
		let id = prefix;
		let suffix = 1;
		while (existingIds.has(id)) id = `${prefix}_${suffix++}`;
		existingIds.add(id);
		return id;
	};
	const id = allocate({ prefix: `agent_media_${index}` });
	const destination = operation.track && operation.track !== "new" ? operation.track : allocate({ prefix: `agent_media_track_${index}` });
	const trim = operation.trimStartSeconds ?? 0;
	const duration = operation.durationSeconds ?? (asset.type === "image" ? 5 : asset.duration! - trim);
	const base = buildElementFromMedia({
		mediaId: asset.id, mediaType: asset.type, name: asset.name,
		duration: mediaTimeFromSeconds({ seconds: duration }),
		startTime: mediaTimeFromSeconds({ seconds: operation.startSeconds }),
	});
	const element = {
		...base, id,
		trimStart: mediaTimeFromSeconds({ seconds: trim }),
		trimEnd: mediaTimeFromSeconds({ seconds: asset.type === "image" ? 0 : Math.max(0, asset.duration! - trim - duration) }),
		sourceDuration: mediaTimeFromSeconds({ seconds: asset.type === "image" ? duration : asset.duration! }),
		params: {
			...base.params,
			...(operation.volumeDb !== undefined ? { volume: operation.volumeDb } : {}),
			...(operation.position ? {
				"transform.positionX": (operation.position.x - 0.5) * canvas.width,
				"transform.positionY": (operation.position.y - 0.5) * canvas.height,
			} : {}),
			...(operation.scale !== undefined ? { "transform.scaleX": operation.scale, "transform.scaleY": operation.scale } : {}),
		},
	};
	if (element.type === "audio") {
		const audio = stageAudioFades({ element, fadeInSeconds: operation.fadeInSeconds, fadeOutSeconds: operation.fadeOutSeconds });
		const existing = tracks.audio.some((track) => track.id === destination);
		return { ...tracks, audio: existing
			? tracks.audio.map((track) => track.id === destination ? { ...track, elements: [...track.elements, audio] } : track)
			: [...tracks.audio, { id: destination, type: "audio", name: asset.name, muted: false, elements: [audio] }] };
	}
	if (element.type !== "image" && element.type !== "video") throw new StagingError({ operationIndex: index, message: "Unsupported media type" });
	const visual = element.type === "video"
		? stageAudioFades({ element, fadeInSeconds: operation.fadeInSeconds, fadeOutSeconds: operation.fadeOutSeconds })
		: element;
	const existing = tracks.overlay.some((track) => track.id === destination);
	return { ...tracks, overlay: existing
		? tracks.overlay.map((track) => track.id === destination && track.type === "video" ? { ...track, elements: [...track.elements, visual] } : track)
		: [{ id: destination, type: "video", name: asset.name, muted: false, hidden: false, elements: [visual] }, ...tracks.overlay] };
}
