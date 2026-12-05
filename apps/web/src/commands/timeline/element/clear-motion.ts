import { EditorCore } from "@/core";
import { Command, type CommandResult } from "@/commands/base-command";
import { withoutMotion } from "@/motion/clear";
import { updateElementInSceneTracks } from "@/timeline";
import type { SceneTracks } from "@/timeline";

/**
 * Drops every motion channel (In, Out, Loop and Ken Burns) from one clip as a
 * single undoable step. Other animation channels, like volume, are kept.
 */
export class ClearMotionCommand extends Command {
	private savedState: SceneTracks | null = null;
	private readonly trackId: string;
	private readonly elementId: string;

	constructor({
		trackId,
		elementId,
	}: {
		trackId: string;
		elementId: string;
	}) {
		super();
		this.trackId = trackId;
		this.elementId = elementId;
	}

	execute(): CommandResult | undefined {
		const editor = EditorCore.getInstance();
		this.savedState = editor.scenes.getActiveScene().tracks;

		const updatedTracks = updateElementInSceneTracks({
			tracks: this.savedState,
			trackId: this.trackId,
			elementId: this.elementId,
			update: (element) => ({
				...element,
				animations: withoutMotion({ animations: element.animations }),
			}),
		});

		editor.timeline.updateTracks(updatedTracks);
		return undefined;
	}

	undo(): void {
		if (!this.savedState) {
			return;
		}

		const editor = EditorCore.getInstance();
		editor.timeline.updateTracks(this.savedState);
	}
}
