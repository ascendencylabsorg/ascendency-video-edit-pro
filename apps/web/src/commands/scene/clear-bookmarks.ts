import { Command, type CommandResult } from "@/commands/base-command";
import { EditorCore } from "@/core";
import type { TScene } from "@/timeline";
import { updateSceneInArray } from "@/timeline/scenes";

export class ClearBookmarksCommand extends Command {
	private savedScenes: TScene[] | null = null;
	private removedCount = 0;

	constructor({ note }: { note?: string } = {}) {
		super();
		this.note = note;
	}

	private note: string | undefined;

	execute(): CommandResult | undefined {
		const editor = EditorCore.getInstance();
		const activeScene = editor.scenes.getActiveScene();
		const activeProject = editor.project.getActive();

		if (!activeScene || !activeProject) {
			return;
		}

		const scenes = editor.scenes.getScenes();
		this.savedScenes = [...scenes];

		const updatedBookmarks =
			this.note === undefined
				? []
				: activeScene.bookmarks.filter(
						(bookmark) => bookmark.note !== this.note,
					);
		this.removedCount = activeScene.bookmarks.length - updatedBookmarks.length;

		const updatedScenes = updateSceneInArray({
			scenes,
			sceneId: activeScene.id,
			updates: { bookmarks: updatedBookmarks },
		});

		editor.scenes.setScenes({ scenes: updatedScenes });
	}

	undo(): void {
		if (this.savedScenes) {
			const editor = EditorCore.getInstance();
			editor.scenes.setScenes({ scenes: this.savedScenes });
		}
	}

	getRemovedCount(): number {
		return this.removedCount;
	}
}
