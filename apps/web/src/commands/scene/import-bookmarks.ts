import { Command, type CommandResult } from "@/commands/base-command";
import { EditorCore } from "@/core";
import type { TScene } from "@/timeline";
import { updateSceneInArray } from "@/timeline/scenes";
import { mergeBookmarks } from "@/review/merge";
import { mediaTime } from "@/wasm";

export class ImportBookmarksCommand extends Command {
	private savedScenes: TScene[] | null = null;

	constructor({
		bookmarks,
	}: {
		bookmarks: readonly { time: number; note?: string; color?: string }[];
	}) {
		super();
		this.bookmarks = bookmarks;
	}

	private bookmarks: readonly { time: number; note?: string; color?: string }[];

	execute(): CommandResult | undefined {
		const editor = EditorCore.getInstance();
		const activeScene = editor.scenes.getActiveScene();
		const activeProject = editor.project.getActive();

		if (!activeScene || !activeProject) {
			return;
		}

		const scenes = editor.scenes.getScenes();
		this.savedScenes = [...scenes];

		const updatedBookmarks = mergeBookmarks({
			existing: activeScene.bookmarks,
			incoming: this.bookmarks,
		}).map((bookmark) => ({
			...bookmark,
			time: mediaTime({ ticks: bookmark.time }),
		}));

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
}
