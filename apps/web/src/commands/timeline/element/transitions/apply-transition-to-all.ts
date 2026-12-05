import { Command, type CommandResult } from "@/commands/base-command";
import { EditorCore } from "@/core";
import type { MediaTime } from "@/wasm";
import type { SceneTracks } from "@/timeline";
import { applyTransitionToAll } from "@/transitions/track-ops";
import type { TransitionPreset, TransitionRefusal } from "@/transitions/types";

export class ApplyTransitionToAllCommand extends Command {
	private savedState: SceneTracks | null = null;
	/** The tracks this command produced, so redo restores the same transition ids. */
	private appliedState: SceneTracks | null = null;
	public refusal: TransitionRefusal | undefined;
	private readonly preset: TransitionPreset;
	private readonly duration: MediaTime;

	constructor({
		preset,
		duration,
	}: {
		preset: TransitionPreset;
		duration: MediaTime;
	}) {
		super();
		this.preset = preset;
		this.duration = duration;
	}

	execute(): CommandResult | undefined {
		const editor = EditorCore.getInstance();
		this.savedState = editor.scenes.getActiveScene().tracks;

		const result = applyTransitionToAll({
			track: this.savedState.main,
			preset: this.preset,
			duration: this.duration,
			makeId: () => crypto.randomUUID(),
		});
		this.refusal = result.ok ? undefined : result.refused;
		if (!result.ok) return undefined;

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
