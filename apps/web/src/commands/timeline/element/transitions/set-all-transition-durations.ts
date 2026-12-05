import { Command, type CommandResult } from "@/commands/base-command";
import { EditorCore } from "@/core";
import type { MediaTime } from "@/wasm";
import type { SceneTracks } from "@/timeline";
import { setAllTransitionDurations } from "@/transitions/track-ops";

export class SetAllTransitionDurationsCommand extends Command {
	private savedState: SceneTracks | null = null;
	/** The tracks this command produced, so redo restores the same result. */
	private appliedState: SceneTracks | null = null;
	public changedCount = 0;
	public refusedCount = 0;
	private readonly duration: MediaTime;

	constructor({ duration }: { duration: MediaTime }) {
		super();
		this.duration = duration;
	}

	execute(): CommandResult | undefined {
		const editor = EditorCore.getInstance();
		this.savedState = editor.scenes.getActiveScene().tracks;

		const result = setAllTransitionDurations({
			track: this.savedState.main,
			duration: this.duration,
		});
		this.changedCount = result.changedCount;
		this.refusedCount = result.refusedCount;
		if (result.changedCount === 0) return undefined;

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
