import { Command, type CommandResult } from "@/commands/base-command";
import { EditorCore } from "@/core";
import type { SceneTracks } from "@/timeline";
import { removeAllTransitions } from "@/transitions/track-ops";

export class RemoveAllTransitionsCommand extends Command {
	private savedState: SceneTracks | null = null;
	/** The tracks this command produced, so redo restores the same result. */
	private appliedState: SceneTracks | null = null;
	public removedCount = 0;

	execute(): CommandResult | undefined {
		const editor = EditorCore.getInstance();
		this.savedState = editor.scenes.getActiveScene().tracks;

		const result = removeAllTransitions({ track: this.savedState.main });
		this.removedCount = result.removedCount;
		if (result.removedCount === 0) return undefined;

		this.appliedState = { ...this.savedState, main: result.track };
		editor.timeline.updateTracks(this.appliedState);
		return undefined;
	}

	redo(): CommandResult | undefined {
		if (!this.appliedState) return this.execute();
		EditorCore.getInstance().timeline.updateTracks(this.appliedState);
		return undefined;
	}

	undo(): void {
		if (this.savedState) {
			const editor = EditorCore.getInstance();
			editor.timeline.updateTracks(this.savedState);
		}
	}
}
