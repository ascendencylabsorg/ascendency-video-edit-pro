import { Command, type CommandResult } from "@/commands/base-command";
import type { SceneTracks } from "@/timeline/types";

/**
 * One validated plan, published as one history entry. The staged result already contains every consequence of
 * the plan, so the command manager must not apply ripple to it a second time (see `includesConsequences`).
 * Undo restores the exact previous tracks; redo republishes the exact staged tracks.
 */
export class EditTransactionCommand extends Command {
	readonly includesConsequences = true;
	readonly label: string;
	private readonly before: SceneTracks;
	private readonly after: SceneTracks;
	/** Publishes tracks to the live project; injected so the command has no hidden global dependency. */
	private readonly publish: (tracks: SceneTracks) => void;

	constructor({
		before,
		after,
		label,
		publish,
	}: {
		before: SceneTracks;
		after: SceneTracks;
		label: string;
		publish: (tracks: SceneTracks) => void;
	}) {
		super();
		this.before = before;
		this.after = after;
		this.label = label;
		this.publish = publish;
	}

	execute(): CommandResult | undefined {
		this.publish(this.after);
		return undefined;
	}

	undo(): void {
		this.publish(this.before);
	}
}

export function commandIncludesConsequences(command: Command): boolean {
	return (command as Partial<EditTransactionCommand>).includesConsequences === true;
}
