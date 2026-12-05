import { Command, type CommandResult } from "@/commands/base-command";
import { EditorCore } from "@/core";
import type { MediaTime } from "@/wasm";
import type { SceneTracks } from "@/timeline";
import { addTransition } from "@/transitions/track-ops";
import type { TransitionPreset, TransitionRefusal } from "@/transitions/types";

export class AddTransitionCommand extends Command {
	private savedState: SceneTracks | null = null;
	/** The tracks this command produced, so redo restores the same transition ids. */
	private appliedState: SceneTracks | null = null;
	public refusal: TransitionRefusal | undefined;
	private readonly elementId: string;
	private readonly preset: TransitionPreset;
	private readonly duration: MediaTime | undefined;

	constructor({
		elementId,
		preset,
		duration,
	}: {
		elementId: string;
		preset: TransitionPreset;
		duration?: MediaTime;
	}) {
		super();
		this.elementId = elementId;
		this.preset = preset;
		this.duration = duration;
	}

	execute(): CommandResult | undefined {
		const editor = EditorCore.getInstance();
		this.savedState = editor.scenes.getActiveScene().tracks;

		const result = addTransition({
			track: this.savedState.main,
			elementId: this.elementId,
			preset: this.preset,
			id: crypto.randomUUID(),
			duration: this.duration,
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
