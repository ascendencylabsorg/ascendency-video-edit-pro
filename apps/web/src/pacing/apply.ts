import { cloneAnimations } from "@/animation";
import { BatchCommand } from "@/commands/batch-command";
import { DeleteElementsCommand } from "@/commands/timeline/element/delete-elements";
import { InsertElementCommand } from "@/commands/timeline/element/insert-element";
import type { EditorCore } from "@/core";
import { getSourceSpanAtClipTime } from "@/retime";
import type { RetimeConfig } from "@/timeline";
import {
	type CreateTimelineElement,
	isRetimableElement,
	type TimelineElement,
} from "@/timeline";
import { findTrackInSceneTracks } from "@/timeline/track-element-update";
import {
	addMediaTime,
	type MediaTime,
	mediaTimeFromSeconds,
	roundMediaTime,
	ZERO_MEDIA_TIME,
} from "@/wasm";
import type { PacingPiece } from "./plan";

/** The clip's whole source length in ticks, trims included. */
function getSourceDuration({
	element,
	retime,
}: {
	element: TimelineElement;
	retime?: RetimeConfig;
}): number {
	if (element.sourceDuration !== undefined) {
		return element.sourceDuration;
	}
	return (
		element.trimStart +
		getSourceSpanAtClipTime({ clipTime: element.duration, retime }) +
		element.trimEnd
	);
}

/**
 * A copy of the source clip at `startTime`, lasting `duration`. The piece keeps
 * the clip's own start (`trimStart`) and gives back the rest of the source, so
 * it reads exactly the first `duration` of the clip it copies.
 */
function buildPiece({
	source,
	duration,
	startTime,
}: {
	source: TimelineElement;
	duration: MediaTime;
	startTime: MediaTime;
}): CreateTimelineElement {
	const retime = isRetimableElement(source) ? source.retime : undefined;
	const sourceDuration = getSourceDuration({ element: source, retime });
	const pieceSpan = roundMediaTime({
		time: getSourceSpanAtClipTime({ clipTime: duration, retime }),
	});
	const trimEnd = Math.max(0, sourceDuration - source.trimStart - pieceSpan);
	const { id: _id, ...rest } = source;

	return {
		...rest,
		startTime,
		duration,
		trimEnd: roundMediaTime({ time: trimEnd }),
		animations: cloneAnimations({
			animations: source.animations,
			shouldRegenerateKeyframeIds: true,
		}),
	};
}

/**
 * One undoable batch that recuts a track to the planned pacing: the planned
 * pieces are inserted on the track back to back from time 0, then the clips
 * they were copied from are removed. No new command class — the batch reuses
 * `InsertElementCommand` (copies land on the given track) and
 * `DeleteElementsCommand`, so one undo restores the originals.
 *
 * Pacing is a cut-only operation: transitions and effects of the reference
 * edit are never read, and nothing from the reference file is added as media.
 */
export function buildPacingCommand({
	editor,
	trackId,
	plan,
}: {
	editor: EditorCore;
	trackId: string;
	plan: PacingPiece[];
}): BatchCommand {
	const tracks = editor.scenes.getActiveScene().tracks;
	const track = findTrackInSceneTracks({ tracks, trackId });
	const elements = track?.elements ?? [];
	const sources = new Map(elements.map((element) => [element.id, element]));

	const inserts: InsertElementCommand[] = [];
	let cursor = ZERO_MEDIA_TIME;
	for (const piece of plan) {
		const source = sources.get(piece.clipId);
		if (!source || piece.duration <= 0) {
			continue;
		}

		const duration = mediaTimeFromSeconds({ seconds: piece.duration });
		inserts.push(
			new InsertElementCommand({
				element: buildPiece({ source, duration, startTime: cursor }),
				// Explicit: the pieces must land on the recut track, not a new one.
				placement: { mode: "explicit", trackId },
			}),
		);
		cursor = addMediaTime({ a: cursor, b: duration });
	}

	// An empty plan must not wipe the track.
	if (inserts.length === 0) {
		return new BatchCommand([]);
	}

	const originals = elements
		.filter((element) => element.type === "video")
		.map((element) => ({ trackId, elementId: element.id }));

	return new BatchCommand([
		...inserts,
		new DeleteElementsCommand({ elements: originals }),
	]);
}
