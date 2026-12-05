import { Command, type CommandResult } from "@/commands/base-command";
import { EditorCore } from "@/core";
import type { MediaTime } from "@/wasm";
import type { SceneTracks } from "@/timeline";
import { updateTransitionDuration } from "@/transitions/track-ops";
import type { TransitionRefusal } from "@/transitions/types";

export class UpdateTransitionCommand extends Command {
	private savedState: SceneTracks | null = null;
	public refusal: TransitionRefusal | undefined;
	private readonly elementId: string;
	private readonly duration: MediaTime;

	constructor({
		elementId,
		duration,
	}: {
		elementId: string;
		duration: MediaTime;
	}) {
		super();
		this.elementId = elementId;
		this.duration = duration;
	}

	execute(): CommandResult | undefined {
		const editor = EditorCore.getInstance();
		this.savedState = editor.scenes.getActiveScene().tracks;

		const result = updateTransitionDuration({
			track: this.savedState.main,
			elementId: this.elementId,
			duration: this.duration,
		});
		this.refusal = result.ok ? undefined : result.refused;
		if (!result.ok) return undefined;

		editor.timeline.updateTracks({ ...this.savedState, main: result.track });
		return undefined;
	}

	undo(): void {
		if (this.savedState) {
			const editor = EditorCore.getInstance();
			editor.timeline.updateTracks(this.savedState);
		}
	}
}
