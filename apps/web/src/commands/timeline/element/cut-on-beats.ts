import { Command, type CommandResult } from "@/commands/base-command";
import { EditorCore } from "@/core";
import type { SceneTracks } from "@/timeline";
import type { MediaTime } from "@/wasm";
import { SplitElementsCommand } from "./split-elements";

/**
 * Cuts one clip at every beat time, leaving the clip in pieces of the same
 * track, and records the whole run as a single undoable step.
 *
 * Each split is delegated to `SplitElementsCommand`, feeding it the right-hand
 * piece left by the previous split, so the cut positions are already known to
 * be ascending and inside the clip (`planBeatCuts` guarantees both).
 */
export class CutOnBeatsCommand extends Command {
	private savedState: SceneTracks | null = null;
	private readonly trackId: string;
	private readonly elementId: string;
	private readonly cuts: number[];

	constructor({
		trackId,
		elementId,
		cuts,
	}: {
		trackId: string;
		elementId: string;
		cuts: number[];
	}) {
		super();
		this.trackId = trackId;
		this.elementId = elementId;
		this.cuts = cuts;
	}

	execute(): CommandResult | undefined {
		const editor = EditorCore.getInstance();
		this.savedState = editor.scenes.getActiveScene().tracks;

		let current: { trackId: string; elementId: string } = {
			trackId: this.trackId,
			elementId: this.elementId,
		};

		// Copy before sorting: the caller's array (`planBeatCuts` output) is
		// read-only to us, and a stale order would cut the wrong piece.
		for (const cut of [...this.cuts].sort((a, b) => a - b)) {
			const split = new SplitElementsCommand({
				elements: [current],
				// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- MediaTime is a plain integer tick count at runtime.
				splitTime: cut as MediaTime,
			});
			split.execute();

			const right = split.getRightSideElements()[0];
			if (!right) break;

			current = right;
		}

		return undefined;
	}

	undo(): void {
		if (this.savedState) {
			const editor = EditorCore.getInstance();
			editor.timeline.updateTracks(this.savedState);
		}
	}
}
