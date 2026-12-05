import { Command, type CommandResult } from "@/commands/base-command";
import { EditorCore } from "@/core";
import type { SceneTracks } from "@/timeline";
import { removeTransition } from "@/transitions/track-ops";
import type { TransitionRefusal } from "@/transitions/types";

export class RemoveTransitionCommand extends Command {
	private savedState: SceneTracks | null = null;
	public refusal: TransitionRefusal | undefined;
	private readonly elementId: string;

	constructor({ elementId }: { elementId: string }) {
		super();
		this.elementId = elementId;
	}

	execute(): CommandResult | undefined {
		const editor = EditorCore.getInstance();
		this.savedState = editor.scenes.getActiveScene().tracks;

		const result = removeTransition({
			track: this.savedState.main,
			elementId: this.elementId,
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
