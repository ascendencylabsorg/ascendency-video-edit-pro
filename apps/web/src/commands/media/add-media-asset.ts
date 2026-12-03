import { Command, type CommandResult } from "@/commands/base-command";
import { EditorCore } from "@/core";
import { toast } from "sonner";
import type { MediaAsset } from "@/media/types";
import { generateUUID } from "@/utils/id";
import { storageService } from "@/services/storage/service";
import type { FrameRate } from "opencut-wasm";
import { hasMediaId } from "@/timeline/element-utils";
import { beginMediaSave, isLatestMediaSave } from "@/media/save-tokens";
import type { TimelineElement } from "@/timeline/types";
import { allTracks, withoutElements } from "@/editing/stage";
import { frameRatesEqual, getHighestImportedVideoFps } from "@/fps/utils";
import { UpdateProjectSettingsCommand } from "@/commands/project";

export class AddMediaAssetCommand extends Command {
	private assetId: string;
	private savedAssets: MediaAsset[] | null = null;
	private createdAsset: MediaAsset | null = null;
	private previousProjectFps: FrameRate | null = null;
	private appliedProjectFps: FrameRate | null = null;

	constructor({
		projectId,
		asset,
		assetId,
		editor,
	}: {
		projectId: string;
		asset: Omit<MediaAsset, "id">;
		assetId?: string;
		editor?: EditorCore;
	}) {
		super();
		this.projectId = projectId;
		this.asset = asset;
		this.assetId = assetId ?? generateUUID();
		this.editor = editor;
	}

	private projectId: string;
	private asset: Omit<MediaAsset, "id">;
	private editor?: EditorCore;

	execute(): CommandResult | undefined {
		const editor = this.editor ?? EditorCore.getInstance();
		this.savedAssets = [...editor.media.getAssets()];

		this.createdAsset = {
			...this.asset,
			id: this.assetId,
		};

		editor.media.setAssets({
			assets: [...this.savedAssets, this.createdAsset],
		});
		this.previousProjectFps = editor.project.getActiveOrNull()?.settings.fps ?? null;
		this.appliedProjectFps = editor.project.ratchetFpsForImportedMedia({
			importedAssets: [this.createdAsset],
		});

		// Saved only once this change commits; a refused or rolled-back change never touches storage.
		const createdAsset = this.createdAsset;
		// Each save of this media (this import, its redo, or undoing its removal) is numbered: only a failure of the latest
		// one, while the media is still in the project, may remove it.
		const assetId = this.assetId;
		editor.command.afterCommit(() => {
			const token = beginMediaSave(assetId);
			storageService
				.saveMediaAsset({
					projectId: this.projectId,
					mediaAsset: createdAsset,
				})
				.catch((error) => {
					console.error("Failed to save media item:", error);
					if (!isLatestMediaSave({ assetId, token })) return;
					if (!editor.media.getAssets().some((asset) => asset.id === this.assetId)) return;

					// Its clips go from every scene that used it, not only the one on screen.
					const usesAsset = (element: TimelineElement) => hasMediaId(element) && element.mediaId === this.assetId;
					const protectedUser = editor.scenes
						.getScenes()
						.flatMap((scene) => allTracks(scene.tracks))
						.flatMap((track): TimelineElement[] => track.elements)
						.find((element) => element.protection && usesAsset(element));
					if (protectedUser) {
						// Removing it would break protected work: keep it in this session and say plainly that it is not saved.
						toast.error(`"${createdAsset.name}" could not be saved to this browser`, {
							description: `It is kept for now because your protected "${protectedUser.name}" uses it. Export your video before closing this tab, or free some space and import it again.`,
						});
						return;
					}

					const currentAssets = editor.media.getAssets();
					editor.media.setAssets({
						assets: currentAssets.filter((asset) => asset.id !== this.assetId),
					});

					for (const scene of editor.scenes.getScenes()) {
						if (!allTracks(scene.tracks).some((track) => track.elements.some(usesAsset))) continue;
						const tracks = withoutElements({ tracks: scene.tracks, remove: usesAsset });
						if (scene.id === editor.scenes.getActiveSceneOrNull()?.id) editor.timeline.updateTracks(tracks);
						else editor.scenes.updateSceneTracks({ tracks, sceneId: scene.id });
					}

					this.restoreProjectFpsAfterFailedSave({ editor });

					if (storageService.isQuotaExceededError({ error })) {
						toast.error("Not enough browser storage", {
							description: error instanceof Error ? error.message : undefined,
						});
					}
				});

		});

		return undefined;
	}

	undo(): void {
		if (this.savedAssets) {
			const editor = this.editor ?? EditorCore.getInstance();
			editor.media.setAssets({ assets: this.savedAssets });
			// Importing may have raised the project's frame rate; undoing the import puts it back.
			this.restoreProjectFpsAfterFailedSave({ editor });

			if (this.createdAsset) {
				editor.command.afterCommit(() => {
					storageService
						.deleteMediaAsset({ projectId: this.projectId, id: this.assetId })
						.catch((error) => {
							console.error("Failed to delete media item on undo:", error);
						});
				});
			}
		}
	}

	getAssetId(): string {
		return this.assetId;
	}

	private restoreProjectFpsAfterFailedSave({
		editor,
	}: {
		editor: EditorCore;
	}): void {
		if (this.previousProjectFps === null || this.appliedProjectFps === null) return;

		const activeProject = editor.project.getActiveOrNull();
		if (!activeProject) return;
		if (
			!this.appliedProjectFps ||
			!frameRatesEqual({
				a: activeProject.settings.fps,
				b: this.appliedProjectFps,
			})
		)
			return;

		const highestRemainingVideoFps = getHighestImportedVideoFps({
			mediaAssets: editor.media.getAssets(),
		});
		const appliedFpsFloat = this.appliedProjectFps.numerator / this.appliedProjectFps.denominator;
		if (
			highestRemainingVideoFps !== null &&
			highestRemainingVideoFps >= appliedFpsFloat
		) {
			return;
		}

		new UpdateProjectSettingsCommand({ fps: this.previousProjectFps }).execute();
	}
}
