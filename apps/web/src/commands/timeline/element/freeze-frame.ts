import {
	Command,
	createElementSelectionResult,
	type CommandResult,
} from "@/commands/base-command";
import { EditorCore } from "@/core";
import type {
	CreateTimelineElement,
	ImageElement,
	SceneTracks,
	TimelineElement,
} from "@/timeline";
import { FREEZE_FRAME_TICKS } from "@/timeline/freeze-frame";
import { generateUUID } from "@/utils/id";
import { addMediaTime, mediaTime, type MediaTime } from "@/wasm";
import { SplitElementsCommand } from "./split-elements";

const FREEZE_FRAME_DURATION = mediaTime({ ticks: FREEZE_FRAME_TICKS });

/**
 * Splits a clip at the playhead, pushes everything after the cut on that track
 * right by the still's length, and drops a still of the frame between the
 * halves. One undo puts the track back exactly as it was.
 */
export class FreezeFrameCommand extends Command {
	private savedState: SceneTracks | null = null;
	private readonly trackId: string;
	private readonly elementId: string;
	private readonly splitTime: MediaTime;
	private readonly imageElement: CreateTimelineElement;
	private readonly stillElementId: string;

	constructor({
		trackId,
		elementId,
		splitTime,
		imageElement,
	}: {
		trackId: string;
		elementId: string;
		splitTime: MediaTime;
		imageElement: CreateTimelineElement;
	}) {
		super();
		this.trackId = trackId;
		this.elementId = elementId;
		this.splitTime = splitTime;
		this.imageElement = imageElement;
		this.stillElementId = generateUUID();
	}

	execute(): CommandResult | undefined {
		const stillElement = this.buildStillElement();
		if (!stillElement) {
			return undefined;
		}

		const editor = EditorCore.getInstance();
		this.savedState = editor.scenes.getActiveScene().tracks;

		// Same cut as a plain split, so trim, retime and animation maths stay in one place.
		const splitCommand = new SplitElementsCommand({
			elements: [{ trackId: this.trackId, elementId: this.elementId }],
			splitTime: this.splitTime,
		});
		splitCommand.execute();

		const rightSide = splitCommand.getRightSideElements()[0];
		if (!rightSide) {
			return undefined;
		}

		const tracks = editor.scenes.getActiveScene().tracks;
		const updatedTracks = this.withStillElement({
			tracks,
			stillElement,
			rightElementId: rightSide.elementId,
		});
		editor.timeline.updateTracks(updatedTracks);

		return createElementSelectionResult([
			{ trackId: this.trackId, elementId: this.stillElementId },
		]);
	}

	undo(): void {
		if (this.savedState) {
			const editor = EditorCore.getInstance();
			editor.timeline.updateTracks(this.savedState);
		}
	}

	private buildStillElement(): ImageElement | null {
		if (this.imageElement.type !== "image") {
			return null;
		}

		return {
			...this.imageElement,
			id: this.stillElementId,
			startTime: this.splitTime,
			duration: FREEZE_FRAME_DURATION,
		};
	}

	private withStillElement({
		tracks,
		stillElement,
		rightElementId,
	}: {
		tracks: SceneTracks;
		stillElement: ImageElement;
		rightElementId: string;
	}): SceneTracks {
		const updateTrack = <
			TTrack extends { id: string; elements: TimelineElement[] },
		>({
			track,
		}: {
			track: TTrack;
		}): TTrack => {
			if (track.id !== this.trackId) {
				return track;
			}

			const shifted = track.elements.map((element) =>
				element.startTime >= this.splitTime
					? {
							...element,
							startTime: addMediaTime({
								a: element.startTime,
								b: FREEZE_FRAME_DURATION,
							}),
						}
					: element,
			);

			// The split half is the anchor: if it is missing the cut never landed.
			if (!shifted.some((element) => element.id === rightElementId)) {
				return track;
			}

			const insertIndex = shifted.findIndex(
				(element) => element.startTime >= this.splitTime,
			);
			const elements: TimelineElement[] = [...shifted];
			elements.splice(
				insertIndex === -1 ? elements.length : insertIndex,
				0,
				stillElement,
			);

			return { ...track, elements } as TTrack;
		};

		return {
			overlay: tracks.overlay.map((track) => updateTrack({ track })),
			main: updateTrack({ track: tracks.main }),
			audio: tracks.audio.map((track) => updateTrack({ track })),
		};
	}
}
