import { Command, type CommandResult } from "@/commands/base-command";
import { EditorCore } from "@/core";
import type { TScene } from "@/timeline";

export class ImportSceneCommand extends Command {
	override getScope(): "project" {
		return "project";
	}

	private savedScenes: TScene[] | null = null;
	private createdScene: TScene | null = null;
	private previousActiveSceneId: string | null = null;

	constructor({ scene }: { scene: Omit<TScene, "createdAt" | "updatedAt"> }) {
		super();
		this.scene = scene;
	}

	private scene: Omit<TScene, "createdAt" | "updatedAt">;

	execute(): CommandResult | undefined {
		const editor = EditorCore.getInstance();
		this.savedScenes = [...editor.scenes.getScenes()];
		this.previousActiveSceneId =
			editor.scenes.getActiveSceneOrNull()?.id ?? null;

		const now = new Date();
		this.createdScene = {
			...this.scene,
			isMain: false,
			createdAt: now,
			updatedAt: now,
		};

		const updatedScenes = [...this.savedScenes, this.createdScene];
		editor.scenes.setScenes({ scenes: updatedScenes });

		try {
			editor.scenes.activateScene({ sceneId: this.createdScene.id });
		} catch {
			// The scene is imported either way; a scene that cannot be activated stays in the list.
		}
		return undefined;
	}

	undo(): void {
		if (!this.savedScenes) return;
		const editor = EditorCore.getInstance();
		editor.scenes.setScenes({ scenes: this.savedScenes });

		if (this.previousActiveSceneId) {
			try {
				editor.scenes.activateScene({ sceneId: this.previousActiveSceneId });
			} catch {
				// The scene list is already restored; activation is only a convenience.
			}
		}
	}

	getSceneId(): string {
		return this.createdScene?.id ?? "";
	}
}
