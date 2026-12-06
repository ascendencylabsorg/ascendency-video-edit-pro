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
import { generateUUID } from "@/utils/id";
import { addMediaTime, type MediaTime } from "@/wasm";

/**
 * Holds the clip's last frame as an image clip straight after it and pushes
 * everything later on that track right by the still's length. One undo puts
 * the track back exactly as it was.
 */
export class ExtendShotCommand extends Command {
	private savedState: SceneTracks | null = null;
	private readonly trackId: string;
	private readonly elementId: string;
	private readonly imageElement: CreateTimelineElement;
	private readonly stillElementId: string;

	constructor({
		trackId,
		elementId,
		imageElement,
	}: {
		trackId: string;
		elementId: string;
		imageElement: CreateTimelineElement;
	}) {
		super();
		this.trackId = trackId;
		this.elementId = elementId;
		this.imageElement = imageElement;
		this.stillElementId = generateUUID();
	}

	execute(): CommandResult | undefined {
		if (this.imageElement.type !== "image") {
			return undefined;
		}

		const editor = EditorCore.getInstance();
		const tracks = editor.scenes.getActiveScene().tracks;
		const clip = this.findClip({ tracks });
		if (!clip) {
			return undefined;
		}

		const stillElement: ImageElement = {
			...this.imageElement,
			id: this.stillElementId,
			startTime: addMediaTime({
				a: clip.startTime,
				b: clip.duration,
			}),
			duration: this.imageElement.duration,
		};

		this.savedState = tracks;
		editor.timeline.updateTracks(
			this.withStillElement({ tracks, stillElement }),
		);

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

	private findClip({
		tracks,
	}: {
		tracks: SceneTracks;
	}): TimelineElement | undefined {
		const allTracks = [tracks.main, ...tracks.overlay, ...tracks.audio];
		const track = allTracks.find((candidate) => candidate.id === this.trackId);
		return track?.elements.find((element) => element.id === this.elementId);
	}

	private withStillElement({
		tracks,
		stillElement,
	}: {
		tracks: SceneTracks;
		stillElement: ImageElement;
	}): SceneTracks {
		const insertAt: MediaTime = stillElement.startTime;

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
				element.startTime >= insertAt
					? {
							...element,
							startTime: addMediaTime({
								a: element.startTime,
								b: stillElement.duration,
							}),
						}
					: element,
			);

			const insertIndex = shifted.findIndex(
				(element) => element.startTime >= insertAt,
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
