import type { EditorCore } from "@/core";
import type { MediaAsset, MediaType } from "@/media/types";
import type { SceneTracks } from "@/timeline";
import { buildElementFromMedia } from "@/timeline/element-utils";
import { DEFAULT_NEW_ELEMENT_DURATION } from "@/timeline/creation";
import { mediaTimeFromSeconds, type MediaTime } from "@/wasm";
import { SplitAtCutsCommand } from "@/commands/timeline/element/split-at-cuts";
import type { InsertElementPlacement } from "@/commands/timeline/element/insert-element";
import { findSceneCuts, loadVideoElement } from "./analyse-video";
import { sampleSize } from "./sample-times";
import { videoFrameSource } from "./sample-frames";

/** Longest video shot splitting will analyse, in seconds (ten minutes). */
export const MAX_SHOT_SPLIT_SECONDS = 600;

const NOT_A_VIDEO_REASON = "Shot split works on videos only.";
const TOO_LONG_REASON = "Shot split works on videos up to 10 minutes.";
const UNKNOWN_LENGTH_REASON = "Video length unknown.";

/**
 * Whether an asset can be dropped on the timeline as shots: a video whose
 * length is known and no longer than `MAX_SHOT_SPLIT_SECONDS`.
 */
export function canAddAsShots({
	type,
	durationSeconds,
}: {
	type: MediaType;
	durationSeconds?: number;
}): { ok: true } | { ok: false; reason: string } {
	if (type !== "video") {
		return { ok: false, reason: NOT_A_VIDEO_REASON };
	}
	if (durationSeconds === undefined || !Number.isFinite(durationSeconds)) {
		return { ok: false, reason: UNKNOWN_LENGTH_REASON };
	}
	if (durationSeconds > MAX_SHOT_SPLIT_SECONDS) {
		return { ok: false, reason: TOO_LONG_REASON };
	}
	return { ok: true };
}

/** One line telling the user what happened, for a toast. */
export function shotSummary({ cutCount }: { cutCount: number }): string {
	if (cutCount <= 0) {
		return "No shot changes found; added as one clip.";
	}
	return `Split into ${cutCount + 1} shots.`;
}

/**
 * Places one media asset on the timeline at `startTime`, exactly the way the
 * media panel already adds a media item to the timeline. Shared so the shot
 * split never grows a second insert path.
 *
 * `placement` defaults to the existing auto placement (the first track with
 * room); the media panel passes `overlayPlacement()` for "Add as overlay".
 */
export function addAssetToTimeline({
	editor,
	asset,
	startTime,
	placement = { mode: "auto" },
}: {
	editor: EditorCore;
	asset: MediaAsset;
	startTime: MediaTime;
	placement?: InsertElementPlacement;
}): void {
	const duration =
		asset.duration != null
			? mediaTimeFromSeconds({ seconds: asset.duration })
			: DEFAULT_NEW_ELEMENT_DURATION;
	const element = buildElementFromMedia({
		mediaId: asset.id,
		mediaType: asset.type,
		name: asset.name,
		duration,
		startTime,
	});
	editor.timeline.insertElement({
		element,
		placement,
	});
}

function collectElementIds({ tracks }: { tracks: SceneTracks }): Set<string> {
	const ids = new Set<string>();
	for (const track of [tracks.main, ...tracks.overlay, ...tracks.audio]) {
		for (const element of track.elements) {
			ids.add(element.id);
		}
	}
	return ids;
}

/** The clip that appeared since `existingIds` was taken, wherever it landed. */
function findInsertedElement({
	tracks,
	existingIds,
}: {
	tracks: SceneTracks;
	existingIds: Set<string>;
}): { trackId: string; elementId: string } | null {
	for (const track of [tracks.main, ...tracks.overlay, ...tracks.audio]) {
		const element = track.elements.find(
			(candidate) => !existingIds.has(candidate.id),
		);
		if (element) {
			return { trackId: track.id, elementId: element.id };
		}
	}
	return null;
}

/** Source seconds of the shot changes in a video, sampled like the Scenes tab. */
async function findAssetCuts({
	asset,
	onProgress,
}: {
	asset: MediaAsset;
	onProgress?: (fraction: number) => void;
}): Promise<number[]> {
	const { video, dispose } = await loadVideoElement({ file: asset.file });
	try {
		const size = sampleSize({
			videoWidth: video.videoWidth,
			videoHeight: video.videoHeight,
		});
		const source = videoFrameSource({ video, ...size });
		const cuts = await findSceneCuts({
			source,
			duration: video.duration,
			videoWidth: video.videoWidth,
			videoHeight: video.videoHeight,
			onProgress,
		});
		return cuts.map((cut) => cut.time);
	} finally {
		dispose();
	}
}

/**
 * Adds a media asset to the timeline at the playhead, finds where its shots
 * change and splits the new clip there in one undoable step. Cut times are
 * source seconds; `SplitAtCutsCommand` maps them onto the clip's timeline the
 * same way the Scenes tab does.
 *
 * If the analysis fails the clip stays whole and the error is rethrown.
 */
export async function addAsShots({
	editor,
	asset,
	onProgress,
}: {
	editor: EditorCore;
	asset: MediaAsset;
	onProgress?: (fraction: number) => void;
}): Promise<{ cutCount: number }> {
	const allowed = canAddAsShots({
		type: asset.type,
		durationSeconds: asset.duration,
	});
	if (!allowed.ok) {
		throw new Error(allowed.reason);
	}

	const existingIds = collectElementIds({
		tracks: editor.scenes.getActiveScene().tracks,
	});
	addAssetToTimeline({
		editor,
		asset,
		startTime: editor.playback.getCurrentTime(),
	});
	const placed = findInsertedElement({
		tracks: editor.scenes.getActiveScene().tracks,
		existingIds,
	});
	if (!placed) {
		throw new Error("The clip could not be added to the timeline.");
	}

	let cuts: number[];
	try {
		cuts = await findAssetCuts({ asset, onProgress });
	} catch (error) {
		throw new Error(
			"Could not analyse this video, so it was added as one clip.",
			{
				cause: error,
			},
		);
	}
	if (cuts.length === 0) {
		return { cutCount: 0 };
	}

	const command = new SplitAtCutsCommand({
		trackId: placed.trackId,
		elementId: placed.elementId,
		cutSeconds: cuts,
		fps: editor.project.getActive().settings.fps,
	});
	editor.command.execute({ command });

	// The command drops cuts that would leave an empty piece, so report the
	// pieces it actually made rather than the raw cut count.
	return { cutCount: Math.max(0, command.getPieceIds().length - 1) };
}
