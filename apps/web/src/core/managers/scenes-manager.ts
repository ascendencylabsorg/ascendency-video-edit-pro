import type { EditorCore } from "@/core";
import type { Bookmark, SceneTracks, TScene } from "@/timeline";
import { storageService } from "@/services/storage/service";
import {
	getMainScene,
	ensureMainScene,
	canDeleteScene,
	findCurrentScene,
} from "@/timeline/scenes";
import {
	getBookmarkAtTime,
	getFrameTime,
	isBookmarkAtTime,
} from "@/timeline/bookmarks/index";
import {
	CreateSceneCommand,
	DeleteSceneCommand,
	MoveBookmarkCommand,
	RemoveBookmarkCommand,
	RenameSceneCommand,
	ToggleBookmarkCommand,
	UpdateBookmarkCommand,
} from "@/commands/scene";
import type { MediaTime } from "@/wasm";
import { protectionViolations } from "@/editing/guard";

export class ScenesManager {
	private active: TScene | null = null;
	private list: TScene[] = [];
	private listeners = new Set<() => void>();
	private lastRejection: string[] | null = null;
	private rejectionListeners = new Set<(messages: string[]) => void>();

	constructor(private editor: EditorCore) {}

	async createScene({
		name,
		isMain = false,
	}: {
		name: string;
		isMain: boolean;
	}): Promise<string> {
		if (!this.editor.project.getActive()) {
			throw new Error("No active project");
		}

		const command = new CreateSceneCommand({ name, isMain });
		this.editor.command.execute({ command });
		return command.getSceneId();
	}

	async deleteScene({ sceneId }: { sceneId: string }): Promise<void> {
		const sceneToDelete = this.list.find((s) => s.id === sceneId);

		if (!sceneToDelete) {
			throw new Error("Scene not found");
		}

		const { canDelete, reason } = canDeleteScene({ scene: sceneToDelete });
		if (!canDelete) {
			throw new Error(reason);
		}

		if (!this.editor.project.getActive()) {
			throw new Error("No active project");
		}

		const command = new DeleteSceneCommand(sceneId);
		this.editor.command.execute({ command });
	}

	async renameScene({
		sceneId,
		name,
	}: {
		sceneId: string;
		name: string;
	}): Promise<void> {
		if (!this.editor.project.getActive()) {
			throw new Error("No active project");
		}

		const command = new RenameSceneCommand({
			sceneId,
			newName: name,
		});
		this.editor.command.execute({ command });
	}

	async switchToScene({ sceneId }: { sceneId: string }): Promise<void> {
		this.activateScene({ sceneId });
	}

	/**
	 * Makes a scene active synchronously. Undo and redo use it to return to the scene a change was made in, so every
	 * command reads and writes its own scene. Any preview or proposal belongs to the scene being left and is dropped.
	 */
	activateScene({ sceneId }: { sceneId: string }): void {
		const targetScene = this.list.find((s) => s.id === sceneId);

		if (!targetScene) {
			throw new Error("Scene not found");
		}
		if (this.active?.id === sceneId) {
			return;
		}
		this.editor.timeline.resetTransientState();

		const activeProject = this.editor.project.getActive();

		if (activeProject) {
			const updatedProject = {
				...activeProject,
				currentSceneId: sceneId,
				metadata: {
					...activeProject.metadata,
					updatedAt: new Date(),
				},
			};

			this.editor.project.setActiveProject({ project: updatedProject });
		}

		this.active = targetScene;
		this.notify();
	}

	async toggleBookmark({ time }: { time: MediaTime }): Promise<void> {
		const command = new ToggleBookmarkCommand(time);
		this.editor.command.execute({ command });
	}

	isBookmarked({ time }: { time: MediaTime }): boolean {
		const activeScene = this.getActiveScene();
		const activeProject = this.editor.project.getActive();

		if (!activeScene || !this.active || !activeProject) return false;

		const frameTime = getFrameTime({
			time,
			fps: activeProject.settings.fps,
		});

		return isBookmarkAtTime({ bookmarks: activeScene.bookmarks, frameTime });
	}

	async removeBookmark({ time }: { time: MediaTime }): Promise<void> {
		const command = new RemoveBookmarkCommand(time);
		this.editor.command.execute({ command });
	}

	async updateBookmark({
		time,
		updates,
	}: {
		time: MediaTime;
		updates: Partial<Omit<Bookmark, "time">>;
	}): Promise<void> {
		const command = new UpdateBookmarkCommand({ time, updates });
		this.editor.command.execute({ command });
	}

	async moveBookmark({
		fromTime,
		toTime,
	}: {
		fromTime: MediaTime;
		toTime: MediaTime;
	}): Promise<void> {
		const command = new MoveBookmarkCommand({ fromTime, toTime });
		this.editor.command.execute({ command });
	}

	getBookmarkAtTime({ time }: { time: MediaTime }) {
		const activeScene = this.active;
		const activeProject = this.editor.project.getActive();

		if (!activeScene || !activeProject) return null;

		const frameTime = getFrameTime({
			time,
			fps: activeProject.settings.fps,
		});

		return getBookmarkAtTime({
			bookmarks: activeScene.bookmarks,
			frameTime,
		});
	}

	async loadProjectScenes({ projectId }: { projectId: string }): Promise<void> {
		try {
			const result = await storageService.loadProject({ id: projectId });
			if (result?.project.scenes) {
				const ensuredScenes = result.project.scenes ?? [];
				const currentScene = findCurrentScene({
					scenes: ensuredScenes,
					currentSceneId: result.project.currentSceneId,
				});

				this.list = ensuredScenes;
				this.active = currentScene;
				this.notify();
			}
		} catch (error) {
			console.error("Failed to load project scenes:", error);
			this.list = [];
			this.active = null;
			this.notify();
		}
	}

	initializeScenes({
		scenes,
		currentSceneId,
	}: {
		scenes: TScene[];
		currentSceneId?: string;
	}): void {
		const ensuredScenes = ensureMainScene({ scenes });
		const currentScene = currentSceneId
			? ensuredScenes.find((s) => s.id === currentSceneId)
			: null;

		const fallbackScene = getMainScene({ scenes: ensuredScenes });

		this.list = ensuredScenes;
		this.active = currentScene || fallbackScene;
		this.notify();

		const hasAddedMainScene = ensuredScenes.length > scenes.length;
		if (hasAddedMainScene) {
			const activeProject = this.editor.project.getActive();

			if (activeProject) {
				const updatedProject = {
					...activeProject,
					scenes: ensuredScenes,
					metadata: {
						...activeProject.metadata,
						updatedAt: new Date(),
					},
				};

				this.editor.project.setActiveProject({ project: updatedProject });
				this.editor.save.markDirty({ force: true });
			}
		}
	}

	clearScenes(): void {
		this.list = [];
		this.active = null;
		this.notify();
	}

	getActiveScene(): TScene {
		if (!this.active) {
			throw new Error("No active scene.");
		}
		return this.active;
	}

	getActiveSceneOrNull(): TScene | null {
		return this.active;
	}

	getScenes(): TScene[] {
		return this.list;
	}

	/**
	 * Publishes a whole scene list (scene and bookmark commands, and their undo). Like a track update, it is refused if
	 * it would change protected work in any scene, or delete a scene that holds protected work.
	 */
	setScenes({
		scenes,
		activeSceneId,
	}: {
		scenes: TScene[];
		activeSceneId?: string;
	}): boolean {
		if (new Set(scenes.map((scene) => scene.id)).size !== scenes.length) {
			this.reject(["Two scenes would share the same id; the change was not made"]);
			return false;
		}
		const next = new Map(scenes.map((scene) => [scene.id, scene]));
		const messages = this.list.flatMap((previous) => {
			const replacement = next.get(previous.id);
			if (!replacement) {
				const holdsProtectedWork = protectionViolations({
					before: previous.tracks,
					after: { ...previous.tracks, main: { ...previous.tracks.main, elements: [] }, overlay: [], audio: [] },
					allowProtectionChange: false,
				});
				return holdsProtectedWork.length > 0 ? [`Scene "${previous.name}" holds protected work and cannot be removed`] : [];
			}
			return protectionViolations({ before: previous.tracks, after: replacement.tracks, allowProtectionChange: false });
		});
		if (messages.length > 0) {
			this.reject(messages);
			return false;
		}
		this.list = scenes;
		const nextActiveSceneId = activeSceneId ?? this.active?.id ?? null;
		// If the active scene is no longer in the list (e.g. undoing the creation of the scene you were in), fall back to
		// the main scene, then the first: never leave scenes with none active.
		this.active =
			(nextActiveSceneId ? scenes.find((scene) => scene.id === nextActiveSceneId) : undefined) ??
			scenes.find((scene) => scene.isMain) ??
			scenes[0] ??
			null;
		this.notify();

		const activeProject = this.editor.project.getActive();
		if (activeProject) {
			const updatedProject = {
				...activeProject,
				scenes,
				metadata: {
					...activeProject.metadata,
					updatedAt: new Date(),
				},
			};
			this.editor.project.setActiveProject({ project: updatedProject });
		}
		return true;
	}

	subscribe(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private notify(): void {
		this.listeners.forEach((fn) => {
			fn();
		});
	}

	/**
	 * Publishes new tracks to a scene (the active one unless `sceneId` is given). Every change passes the protection
	 * guard: one that alters something a person protected is refused, the scene keeps its tracks, and the refusal is
	 * kept for `takeRejection()`. Only the explicit protect / unprotect action may change protection itself.
	 */
	updateSceneTracks({
		tracks,
		sceneId,
		allowProtectionChange = false,
	}: {
		tracks: SceneTracks;
		sceneId?: string;
		allowProtectionChange?: boolean;
	}): boolean {
		const target = sceneId ? this.list.find((scene) => scene.id === sceneId) : this.active;
		if (!target) return false;

		const violations = protectionViolations({ before: target.tracks, after: tracks, allowProtectionChange });
		if (violations.length > 0) {
			this.reject(violations);
			return false;
		}

		const updatedScene: TScene = { ...target, tracks, updatedAt: new Date() };
		this.list = this.list.map((scene) => (scene.id === target.id ? updatedScene : scene));
		if (this.active?.id === target.id) this.active = updatedScene;
		this.notify();

		const activeProject = this.editor.project.getActive();
		if (activeProject) {
			const updatedProject = {
				...activeProject,
				scenes: this.list,
				metadata: {
					...activeProject.metadata,
					updatedAt: new Date(),
				},
			};
			this.editor.project.setActiveProject({ project: updatedProject });
		}
		return true;
	}

	/** The scene list and active scene, so a refused change can be rolled back completely. */
	captureState(): { list: TScene[]; activeId: string | null } {
		return { list: this.list, activeId: this.active?.id ?? null };
	}

	/**
	 * Puts back a state captured moments earlier, before a change that was then refused. It bypasses the guard because
	 * it only ever restores a state that was already published (and so already passed it).
	 */
	restoreState({ list, activeId }: { list: TScene[]; activeId: string | null }): void {
		if (this.list === list && this.active?.id === activeId) return;
		this.list = list;
		this.active = activeId ? (list.find((scene) => scene.id === activeId) ?? null) : null;
		this.notify();
		const activeProject = this.editor.project.getActiveOrNull();
		if (activeProject) {
			this.editor.project.setActiveProject({ project: { ...activeProject, scenes: list, currentSceneId: activeId ?? activeProject.currentSceneId } });
		}
	}

	/** Refuses a change before it is attempted (for commands with side effects outside the scenes, such as storage). */
	refuse(messages: string[]): void {
		this.reject(messages);
	}

	private reject(messages: string[]): void {
		this.lastRejection = messages;
		this.rejectionListeners.forEach((listener) => listener(messages));
	}

	/** Returns and clears the most recent refusal, so a command can tell that its change was not published. */
	takeRejection(): string[] | null {
		const rejection = this.lastRejection;
		this.lastRejection = null;
		return rejection;
	}

	/** Lets the interface explain refusals to the person. */
	onRejection(listener: (messages: string[]) => void): () => void {
		this.rejectionListeners.add(listener);
		return () => this.rejectionListeners.delete(listener);
	}
}
