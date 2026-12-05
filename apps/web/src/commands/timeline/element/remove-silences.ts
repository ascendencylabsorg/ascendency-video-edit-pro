import { Command, type CommandResult } from "@/commands/base-command";
import { EditorCore } from "@/core";
import type { SceneTracks, TimelineTrack } from "@/timeline";
import { findTrackInSceneTracks } from "@/timeline/track-element-update";
import { mediaTime, type MediaTime } from "@/wasm";
import { DeleteElementsCommand } from "./delete-elements";
import { SplitElementsCommand } from "./split-elements";

interface KeepSegment {
	start: number;
	end: number;
}

interface Piece {
	trackId: string;
	elementId: string;
	start: number;
	end: number;
}

/**
 * Turns a silence-removal plan (`planSilenceRemoval`) into an edit: splits the
 * clip at every keep boundary, deletes the pieces that are not fully inside a
 * kept segment, and optionally closes the gaps by sliding later clips on the
 * same track left. Recorded as one undoable step.
 *
 * Splits and deletes go through `SplitElementsCommand` / `DeleteElementsCommand`
 * exactly like `CutOnBeatsCommand`, so the whole run is undone by restoring the
 * tracks saved before the first edit.
 */
export class RemoveSilencesCommand extends Command {
	private savedState: SceneTracks | null = null;
	private readonly trackId: string;
	private readonly elementId: string;
	private readonly keep: KeepSegment[];
	private readonly ripple: boolean;

	constructor({
		trackId,
		elementId,
		keep,
		ripple,
	}: {
		trackId: string;
		elementId: string;
		keep: { start: number; end: number }[];
		ripple: boolean;
	}) {
		super();
		this.trackId = trackId;
		this.elementId = elementId;
		this.keep = keep;
		this.ripple = ripple;
	}

	execute(): CommandResult | undefined {
		const editor = EditorCore.getInstance();
		this.savedState = editor.scenes.getActiveScene().tracks;

		const track = findTrackInSceneTracks({
			tracks: this.savedState,
			trackId: this.trackId,
		});
		const element = track?.elements.find(
			(candidate) => candidate.id === this.elementId,
		);
		if (!track || !element) {
			return undefined;
		}

		const clipStart = element.startTime;
		const clipEnd = element.startTime + element.duration;

		// Copy before sorting/clamping: the caller's plan is read-only to us.
		const keep: KeepSegment[] = this.keep
			.map((segment) => ({
				start: Math.min(Math.max(segment.start, clipStart), clipEnd),
				end: Math.min(Math.max(segment.end, clipStart), clipEnd),
			}))
			.filter((segment) => segment.end > segment.start)
			.sort((left, right) => left.start - right.start);

		if (keep.length === 0) {
			new DeleteElementsCommand({
				elements: [{ trackId: this.trackId, elementId: this.elementId }],
			}).execute();
			this.applyRipple({
				clipStart,
				removed: [{ start: clipStart, end: clipEnd }],
			});
			return undefined;
		}

		const boundaries = [
			...new Set(
				keep
					.flatMap((segment) => [segment.start, segment.end])
					.filter((time) => time > clipStart && time < clipEnd),
			),
		].sort((left, right) => left - right);

		const pieces: Piece[] = [];
		let current: { trackId: string; elementId: string } = {
			trackId: this.trackId,
			elementId: this.elementId,
		};
		let pieceStart: number = clipStart;

		for (const boundary of boundaries) {
			const split = new SplitElementsCommand({
				elements: [current],
				// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- MediaTime is a plain integer tick count at runtime.
				splitTime: boundary as MediaTime,
			});
			split.execute();

			const right = split.getRightSideElements()[0];
			if (!right) break;

			pieces.push({ ...current, start: pieceStart, end: boundary });
			current = right;
			pieceStart = boundary;
		}
		pieces.push({ ...current, start: pieceStart, end: clipEnd });

		const removed: KeepSegment[] = [];
		const toDelete: { trackId: string; elementId: string }[] = [];
		for (const piece of pieces) {
			const kept = keep.some(
				(segment) => piece.start >= segment.start && piece.end <= segment.end,
			);
			if (kept) continue;
			removed.push({ start: piece.start, end: piece.end });
			toDelete.push({ trackId: piece.trackId, elementId: piece.elementId });
		}

		if (toDelete.length > 0) {
			new DeleteElementsCommand({ elements: toDelete }).execute();
		}

		this.applyRipple({ clipStart, removed });

		return undefined;
	}

	/**
	 * Slides the remaining elements of this track left by the removed time that
	 * lies before each one. Other tracks are untouched (no cross-track ripple).
	 */
	private applyRipple({
		clipStart,
		removed,
	}: {
		clipStart: MediaTime;
		removed: KeepSegment[];
	}): void {
		if (!this.ripple || removed.length === 0) {
			return;
		}

		const editor = EditorCore.getInstance();
		const tracks = editor.scenes.getActiveScene().tracks;

		// Removed time inside the clip that falls before `time`; for anything at
		// or past the clip end this is the total removed.
		const shiftFor = (time: MediaTime) =>
			removed.reduce(
				(total, segment) =>
					total + Math.max(0, Math.min(segment.end, time) - segment.start),
				0,
			);

		let changed = false;
		const withRipple = <TTrack extends TimelineTrack>(
			track: TTrack,
		): TTrack => {
			if (track.id !== this.trackId) {
				return track;
			}

			const elements = track.elements.map((element) => {
				if (element.startTime < clipStart) {
					return element;
				}
				const shift = shiftFor(element.startTime);
				if (shift === 0) {
					return element;
				}
				changed = true;
				return {
					...element,
					startTime: mediaTime({ ticks: element.startTime - shift }),
				};
			});

			return changed ? ({ ...track, elements } as TTrack) : track;
		};

		const nextTracks: SceneTracks = {
			overlay: tracks.overlay.map((track) => withRipple(track)),
			main: withRipple(tracks.main),
			audio: tracks.audio.map((track) => withRipple(track)),
		};

		if (changed) {
			editor.timeline.updateTracks(nextTracks);
		}
	}

	undo(): void {
		if (this.savedState) {
			const editor = EditorCore.getInstance();
			editor.timeline.updateTracks(this.savedState);
		}
	}
}
