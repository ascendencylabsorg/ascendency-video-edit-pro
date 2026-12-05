import type { VolumeChange } from "@/audio-analysis/loudness";
import { Command, type CommandResult } from "@/commands/base-command";
import { UpdateElementsCommand } from "./update-elements";

/**
 * Applies a loudness normalization plan as a single undoable step: one inner
 * UpdateElementsCommand rewrites every clip's volume, so undo restores them all.
 */
export class NormalizeLoudnessCommand extends Command {
	private readonly changes: VolumeChange[];
	private inner: UpdateElementsCommand | null = null;

	constructor({ changes }: { changes: VolumeChange[] }) {
		super();
		this.changes = changes;
	}

	execute(): CommandResult | undefined {
		this.inner = new UpdateElementsCommand({
			updates: this.changes.map((change) => ({
				trackId: change.trackId,
				elementId: change.elementId,
				patch: { params: { volume: change.volumeDb } },
			})),
		});
		return this.inner.execute();
	}

	undo(): void {
		this.inner?.undo();
	}
}
