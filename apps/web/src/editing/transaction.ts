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
	private readonly imports: readonly Command[];

	constructor({
		before,
		after,
		label,
		publish,
		imports = [],
	}: {
		before: SceneTracks;
		after: SceneTracks;
		label: string;
		publish: (tracks: SceneTracks) => void;
		imports?: readonly Command[];
	}) {
		super();
		this.before = before;
		this.after = after;
		this.label = label;
		this.publish = publish;
		this.imports = imports;
	}

	execute(): CommandResult | undefined {
		for (const command of this.imports) command.execute();
		this.publish(this.after);
		return undefined;
	}

	undo(): void {
		this.publish(this.before);
		for (const command of [...this.imports].reverse()) command.undo();
	}
}

export function commandIncludesConsequences(command: Command): boolean {
	return (command as Partial<EditTransactionCommand>).includesConsequences === true;
}
