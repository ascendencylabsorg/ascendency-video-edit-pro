import { Command, type CommandResult } from "@/commands/base-command";
import { EditorCore } from "@/core";
import type { TScene } from "@/timeline";
import { updateSceneInArray } from "@/timeline/scenes";
import { mergeBeatBookmarks } from "@/timeline/bookmarks/index";

export class AddBeatBookmarksCommand extends Command {
	private savedScenes: TScene[] | null = null;

	constructor({
		times,
		note,
		color,
	}: {
		times: number[];
		note?: string;
		color?: string;
	}) {
		super();
		this.times = times;
		this.note = note;
		this.color = color;
	}

	private times: number[];
	private note: string | undefined;
	private color: string | undefined;

	execute(): CommandResult | undefined {
		const editor = EditorCore.getInstance();
		const activeScene = editor.scenes.getActiveScene();
		const activeProject = editor.project.getActive();

		if (!activeScene || !activeProject) {
			return;
		}

		const scenes = editor.scenes.getScenes();
		this.savedScenes = [...scenes];

		const updatedBookmarks = mergeBeatBookmarks({
			bookmarks: activeScene.bookmarks,
			times: this.times,
			note: this.note,
			color: this.color,
		});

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
