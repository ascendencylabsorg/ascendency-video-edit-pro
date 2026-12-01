import type { EditorCore } from "@/core";
import type { Command, CommandResult } from "@/commands";
import type { EditorSelectionSnapshot } from "@/selection/editor-selection";
import { applyRippleAdjustments, computeRippleAdjustments } from "@/ripple";
import type { SceneTracks } from "@/timeline/types";
import { commandIncludesConsequences } from "@/editing/transaction";

interface CommandHistoryEntry {
	command: Command;
	/** Where the change was made: undo and redo return there first, so a command never acts on another scene. */
	projectId: string | null;
	sceneId: string | null;
	scope: "scene" | "project";
	previousSelection: EditorSelectionSnapshot;
	selectionOverride?: EditorSelectionSnapshot;
}

export class CommandManager {
	public isRippleEnabled = false;
	private history: CommandHistoryEntry[] = [];
	private redoStack: CommandHistoryEntry[] = [];
	private reactors: Array<() => void> = [];

	constructor(private editor: EditorCore) {}

	execute({ command }: { command: Command }): Command {
		const location = { ...this.currentLocation(), scope: command.scope };
		// A staged edit transaction already contains its ripple consequences; applying ripple again would move
		// attached material twice.
		const beforeTracks =
			this.isRippleEnabled && !commandIncludesConsequences(command)
				? (this.editor.scenes.getActiveSceneOrNull()?.tracks ?? null)
				: null;
		const previousSelection = this.getSelectionSnapshot();
		const snapshot = this.editor.scenes.captureState();
		this.editor.scenes.takeRejection();
		const result = command.execute();
		if (this.editor.scenes.takeRejection()) {
			// All or nothing: if any part was refused, every part already published (e.g. earlier children of a batch) is
			// rolled back, so nothing changed and nothing enters history.
			this.editor.scenes.restoreState(snapshot);
			return command;
		}
		this.applyRippleIfEnabled({ beforeTracks });
		const selectionOverride = this.applySelectionOverride(result);
		this.runReactors();
		this.history.push({
			command,
			...location,
			previousSelection,
			selectionOverride,
		});
		this.redoStack = [];
		return command;
	}

	push({ command }: { command: Command }): void {
		this.history.push({
			command,
			...this.currentLocation(),
			scope: command.scope,
			previousSelection: this.getSelectionSnapshot(),
		});
		this.redoStack = [];
	}

	registerReactor(reactor: () => void): void {
		this.reactors.push(reactor);
	}

	undo(): void {
		if (this.history.length === 0) return;
		const entry = this.history.pop();
		if (entry && !this.returnTo(entry)) {
			// Made in a project that is no longer open: it cannot be undone here, and older entries are equally stale.
			this.clear();
			return;
		}
		const snapshot = this.editor.scenes.captureState();
		this.editor.scenes.takeRejection();
		entry?.command.undo();
		if (entry && this.editor.scenes.takeRejection()) {
			this.editor.scenes.restoreState(snapshot);
			this.history.push(entry);
			return;
		}
		if (entry) {
			// Only restore selection for commands that explicitly changed it.
			// Commands without selection intent leave selection untouched,
			// preserving any UI-driven selection changes (clicks, box select)
			// that happened between commands. Commands that remove editor-owned
			// selection targets must declare a selection override to clear stale refs.
			if (entry.selectionOverride !== undefined) {
				this.editor.selection.restoreSnapshot({
					snapshot: entry.previousSelection,
				});
			}
			this.redoStack.push(entry);
		}
	}

	redo(): void {
		if (this.redoStack.length === 0) return;
		const entry = this.redoStack.pop();
		if (!entry) {
			return;
		}
		if (!this.returnTo(entry)) {
			this.clear();
			return;
		}

		const beforeTracks =
			this.isRippleEnabled && !commandIncludesConsequences(entry.command)
				? (this.editor.scenes.getActiveSceneOrNull()?.tracks ?? null)
				: null;
		const previousSelection = this.getSelectionSnapshot();
		const snapshot = this.editor.scenes.captureState();
		this.editor.scenes.takeRejection();
		const result = entry.command.redo();
		if (this.editor.scenes.takeRejection()) {
			this.editor.scenes.restoreState(snapshot);
			this.redoStack.push(entry);
			return;
		}
		this.applyRippleIfEnabled({ beforeTracks });
		const selectionOverride = this.applySelectionOverride(result);
		this.runReactors();

		this.history.push({
			command: entry.command,
			projectId: entry.projectId,
			sceneId: entry.sceneId,
			scope: entry.scope,
			previousSelection,
			selectionOverride,
		});
	}

	canUndo(): boolean {
		return this.history.length > 0;
	}

	canRedo(): boolean {
		return this.redoStack.length > 0;
	}

	clear(): void {
		this.history = [];
		this.redoStack = [];
	}

	private currentLocation(): { projectId: string | null; sceneId: string | null } {
		return {
			projectId: this.editor.project.getActiveOrNull()?.metadata.id ?? null,
			sceneId: this.editor.scenes.getActiveSceneOrNull()?.id ?? null,
		};
	}

	/** Brings the entry's scene forward; false if the entry belongs to a project that is not open. */
	private returnTo(entry: CommandHistoryEntry): boolean {
		const here = this.currentLocation();
		if (entry.projectId !== here.projectId) return false;
		// A scene-list change (e.g. deleting the scene that was active) is undone from wherever the person now is.
		if (entry.scope === "project") return true;
		if (entry.sceneId && entry.sceneId !== here.sceneId) {
			if (!this.editor.scenes.getScenes().some((scene) => scene.id === entry.sceneId)) return false;
			this.editor.scenes.activateScene({ sceneId: entry.sceneId });
		}
		return true;
	}

	private getSelectionSnapshot(): EditorSelectionSnapshot {
		return this.editor.selection.getSnapshot();
	}

	private applySelectionOverride(
		result: CommandResult | undefined,
	): EditorSelectionSnapshot | undefined {
		if (!result?.selection) {
			return undefined;
		}
		return this.editor.selection.applySelectionPatch({
			patch: result.selection,
		});
	}

	private runReactors(): void {
		for (const reactor of this.reactors) {
			reactor();
		}
	}

	private applyRippleIfEnabled({
		beforeTracks,
	}: {
		beforeTracks: SceneTracks | null;
	}): void {
		if (!this.isRippleEnabled || !beforeTracks) {
			return;
		}

		const afterTracks = this.editor.scenes.getActiveSceneOrNull()?.tracks;
		if (!afterTracks) {
			return;
		}
		const adjustments = computeRippleAdjustments({
			beforeTracks,
			afterTracks,
		});
		if (adjustments.length === 0) {
			return;
		}

		const tracksWithRipple = applyRippleAdjustments({
			tracks: afterTracks,
			adjustments,
		});
		this.editor.timeline.updateTracks(tracksWithRipple);
	}
}
