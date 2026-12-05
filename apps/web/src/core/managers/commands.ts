import type { EditorCore } from "@/core";
import type { Command, CommandResult } from "@/commands";
import type { EditorSelectionSnapshot } from "@/selection/editor-selection";
import { applyRippleAdjustments, computeRippleAdjustments } from "@/ripple";
import type { SceneTracks } from "@/timeline/types";
import { commandIncludesConsequences } from "@/editing/transaction";

export interface CommandHistoryEntry {
	command: Command;
	/** Where the change was made: undo and redo return there first, so a command never acts on another scene. */
	projectId: string | null;
	sceneId: string | null;
	scope: "scene" | "project";
	previousSelection: EditorSelectionSnapshot;
	selectionOverride?: EditorSelectionSnapshot;
}

/** Runs every step even if one throws; failures are logged, never allowed to break the change they belong to. */
function runEach({ label, steps }: { label: string; steps: ReadonlyArray<() => void> }): void {
	for (const step of steps) {
		try {
			step();
		} catch (error) {
			console.error(`Failed ${label}:`, error);
		}
	}
}

export class CommandManager {
	public isRippleEnabled = false;
	private history: CommandHistoryEntry[] = [];
	private redoStack: CommandHistoryEntry[] = [];
	private reactors: Array<() => void> = [];
	/** UI subscriptions that only need to know that the edit list changed. */
	private historyListeners: Array<() => void> = [];
	/** How many commands are running inside one another: only the outermost owns history, refusal and rollback. */
	private depth = 0;
	/** Irreversible effects (storage writes, revoking files, clearing caches) held until the outermost change commits. */
	private pendingEffects: Array<() => void> = [];
	/** Clean-up for resources a change took before it was refused (e.g. a file URL created during undo). */
	private pendingCompensations: Array<() => void> = [];

	/** Registers clean-up to run only if the current change is refused or fails; outside any change it does nothing. */
	onRollback(compensation: () => void): void {
		if (this.depth > 0) this.pendingCompensations.push(compensation);
	}

	/**
	 * Runs an irreversible effect only once the change that wants it has committed. Outside any command it runs now;
	 * inside one it waits, and is dropped if the change is refused and rolled back.
	 */
	afterCommit(effect: () => void): void {
		if (this.depth === 0) effect();
		else this.pendingEffects.push(effect);
	}

	/** Runs `work` as part of the outermost change; returns whether everything it published was accepted. */
	private transact({ work, onRefused }: { work: () => void; onRefused: () => void }): boolean {
		const snapshot = this.capture();
		this.editor.scenes.takeRejection();
		this.depth += 1;
		let failure: unknown = null;
		try {
			work();
		} catch (error) {
			failure = error ?? new Error("A command failed");
		} finally {
			this.depth -= 1;
		}
		const effects = this.pendingEffects;
		const compensations = this.pendingCompensations;
		this.pendingEffects = [];
		this.pendingCompensations = [];
		const refused = this.editor.scenes.takeRejection() !== null;
		if (refused || failure !== null) {
			// All or nothing: everything already published is rolled back, held effects never run, anything the change
			// took is given back, and history is left exactly as it was. A crash is treated the same, then re-raised.
			this.rollback(snapshot);
			onRefused();
			runEach({ label: "clean-up after a refused change", steps: compensations });
			if (failure !== null) throw failure;
			return false;
		}
		// The change is committed; one failing effect (a cache or storage call) must neither stop the others nor undo it.
		runEach({ label: "effect after a committed change", steps: effects });
		return true;
	}

	constructor(private editor: EditorCore) {}

	execute({ command }: { command: Command }): Command {
		if (this.depth > 0) {
			// A command started by another command (e.g. media removal deleting its clips) is part of that change: the
			// outer command owns its history entry, its refusal and its rollback.
			command.execute();
			return command;
		}
		const location = { ...this.currentLocation(), scope: command.getScope() };
		// A staged edit transaction already contains its ripple consequences; applying ripple again would move
		// attached material twice.
		const beforeTracks =
			this.isRippleEnabled && !commandIncludesConsequences(command)
				? (this.editor.scenes.getActiveSceneOrNull()?.tracks ?? null)
				: null;
		const previousSelection = this.getSelectionSnapshot();
		let result: CommandResult | undefined;
		const committed = this.transact({
			work: () => {
				result = command.execute();
			},
			onRefused: () => {},
		});
		if (!committed) return command;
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
		this.notifyHistoryChanged();
		return command;
	}

	push({ command }: { command: Command }): void {
		if (this.depth > 0) return;
		this.history.push({
			command,
			...this.currentLocation(),
			scope: command.getScope(),
			previousSelection: this.getSelectionSnapshot(),
		});
		this.redoStack = [];
		this.notifyHistoryChanged();
	}

	registerReactor(reactor: () => void): void {
		this.reactors.push(reactor);
	}

	/** Applied edits, oldest first. Read-only: callers must go through undo and redo to move in it. */
	getHistory(): readonly CommandHistoryEntry[] {
		return this.history;
	}

	/** Undone edits, oldest first: the last entry is the one a single redo brings back. */
	getRedoStack(): readonly CommandHistoryEntry[] {
		return this.redoStack;
	}

	/** Hears about every change to the two lists; returns the unsubscriber. */
	subscribe({ listener }: { listener: () => void }): () => void {
		this.historyListeners.push(listener);
		return () => {
			this.historyListeners = this.historyListeners.filter(
				(candidate) => candidate !== listener,
			);
		};
	}

	private notifyHistoryChanged(): void {
		for (const listener of this.historyListeners) {
			listener();
		}
	}

	undo(): void {
		if (this.history.length === 0) return;
		const entry = this.history.pop();
		if (entry && !this.returnTo(entry)) {
			// Made in a project that is no longer open: it cannot be undone here, and older entries are equally stale.
			this.clear();
			return;
		}
		if (!entry) return;
		const committed = this.transact({ work: () => entry.command.undo(), onRefused: () => this.history.push(entry) });
		if (!committed) return;
		// Only restore selection for commands that explicitly changed it. Commands without selection intent leave
		// selection untouched, preserving UI-driven selection changes made between commands; commands that remove
		// editor-owned selection targets must declare a selection override to clear stale refs.
		if (entry.selectionOverride !== undefined) {
			this.editor.selection.restoreSnapshot({ snapshot: entry.previousSelection });
		}
		this.redoStack.push(entry);
		this.notifyHistoryChanged();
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
		let result: CommandResult | undefined;
		const committed = this.transact({
			work: () => {
				result = entry.command.redo();
			},
			onRefused: () => this.redoStack.push(entry),
		});
		if (!committed) return;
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
		this.notifyHistoryChanged();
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
		this.notifyHistoryChanged();
	}

	/** Everything a command can publish: the project (settings included), its scenes, and the media list. */
	private capture() {
		return {
			project: this.editor.project.getActiveOrNull(),
			scenes: this.editor.scenes.captureState(),
			assets: this.editor.media.getAssets(),
		};
	}

	/** Puts back exactly what was captured, so a refused change leaves no part of itself behind. */
	private rollback(snapshot: ReturnType<CommandManager["capture"]>): void {
		if (snapshot.project && this.editor.project.getActiveOrNull() !== snapshot.project) {
			this.editor.project.setActiveProject({ project: snapshot.project });
		}
		this.editor.scenes.restoreState(snapshot.scenes);
		if (this.editor.media.getAssets() !== snapshot.assets) this.editor.media.setAssets({ assets: snapshot.assets });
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
		if (!entry.sceneId || entry.sceneId === here.sceneId) return true;
		if (this.editor.scenes.getScenes().some((scene) => scene.id === entry.sceneId)) {
			this.editor.scenes.activateScene({ sceneId: entry.sceneId });
			return true;
		}
		// The scene is gone. Only a change to the scene list itself (for example deleting that scene) can be undone
		// from elsewhere; a change made inside a scene that no longer exists cannot.
		return entry.scope === "project";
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
