import { Command, type CommandResult } from "@/commands/base-command";
import { EditorCore } from "@/core";
import type { MediaAsset } from "@/media/types";
import { buildWaveformSourceKey } from "@/media/waveform-summary";
import { storageService } from "@/services/storage/service";
import { videoCache } from "@/services/video-cache/service";
import { waveformCache } from "@/services/waveform-cache/service";
import { hasMediaId } from "@/timeline/element-utils";
import { beginMediaSave } from "@/media/save-tokens";
import type { TimelineElement } from "@/timeline/types";
import { allTracks, withoutElements } from "@/editing/stage";
import type { SceneTracks } from "@/timeline";

export class RemoveMediaAssetCommand extends Command {
	private savedAssets: MediaAsset[] | null = null;
	private savedScenes: Array<{ id: string; tracks: SceneTracks }> | null = null;
	private removedAsset: MediaAsset | null = null;

	constructor({
		projectId,
		assetId,
	}: {
		projectId: string;
		assetId: string;
	}) {
		super();
		this.projectId = projectId;
		this.assetId = assetId;
	}

	private projectId: string;
	private assetId: string;

	execute(): CommandResult | undefined {
		const editor = EditorCore.getInstance();
		const assets = editor.media.getAssets();

		this.savedAssets = [...assets];

		this.removedAsset =
			assets.find((media) => media.id === this.assetId) ?? null;

		if (!this.removedAsset) {
			console.error("Media asset not found:", this.assetId);
			return;
		}

		// Protection first, before anything irreversible (revoking the file, clearing caches, deleting from storage):
		// media used by a protected element in any scene cannot be removed.
		const protectedUsers = editor.scenes
			.getScenes()
			.flatMap((scene) => allTracks(scene.tracks))
			.flatMap((track): TimelineElement[] => track.elements)
			.filter((element) => element.protection && hasMediaId(element) && element.mediaId === this.assetId);
		if (protectedUsers.length > 0) {
			const name = this.removedAsset.name;
			this.removedAsset = null;
			editor.scenes.refuse([
				`"${name}" is used by protected work (${protectedUsers.map((element) => element.name).join(", ")}) and cannot be removed. Remove the protection in the Director panel first.`,
			]);
			return;
		}

		// Irreversible effects wait until the change commits; a refused or rolled-back change never touches them.
		const removed = this.removedAsset;
		const assetId = this.assetId;
		const projectId = this.projectId;
		// Each is registered on its own, so one that fails (e.g. a cache) never stops the others (e.g. the storage delete).
		editor.command.afterCommit(() => {
			if (removed.url) URL.revokeObjectURL(removed.url);
		});
		editor.command.afterCommit(() => {
			if (removed.thumbnailUrl) URL.revokeObjectURL(removed.thumbnailUrl);
		});
		editor.command.afterCommit(() => videoCache.clearVideo({ mediaId: assetId }));
		editor.command.afterCommit(() => waveformCache.clearSource({ sourceKey: buildWaveformSourceKey({ kind: "media", id: assetId }) }));
		editor.command.afterCommit(() => {
			storageService.deleteMediaAsset({ projectId, id: assetId }).catch((error) => {
				console.error("Failed to delete media item:", error);
			});
		});

		editor.media.setAssets({
			assets: assets.filter((media) => media.id !== this.assetId),
		});

		// Its clips go from every scene that uses it, not only the one on screen: no clip may point at deleted media.
		this.savedScenes = editor.scenes.getScenes().map((scene) => ({ id: scene.id, tracks: scene.tracks }));
		for (const scene of this.savedScenes) {
			const usesAsset = (element: TimelineElement) => hasMediaId(element) && element.mediaId === this.assetId;
			if (!allTracks(scene.tracks).some((track) => track.elements.some(usesAsset))) continue;
			const tracks = withoutElements({ tracks: scene.tracks, remove: usesAsset });
			if (scene.id === editor.scenes.getActiveSceneOrNull()?.id) editor.timeline.updateTracks(tracks);
			else editor.scenes.updateSceneTracks({ tracks, sceneId: scene.id });
		}
		return undefined;
	}

	undo(): void {
		const editor = EditorCore.getInstance();

		if (this.savedAssets && this.removedAsset) {
			const url = URL.createObjectURL(this.removedAsset.file);
			// If this undo is refused, the new URL is released rather than leaked.
			editor.command.onRollback(() => URL.revokeObjectURL(url));
			const restoredAsset: MediaAsset = { ...this.removedAsset, url };

			editor.media.setAssets({
				assets: this.savedAssets.map((a) =>
					a.id === this.assetId ? restoredAsset : a,
				),
			});

			editor.command.afterCommit(() => {
				// A new save of this media: any older save that fails afterwards must not remove it again.
				beginMediaSave(restoredAsset.id);
				storageService
					.saveMediaAsset({
						projectId: this.projectId,
						mediaAsset: restoredAsset,
					})
					.catch((error) => {
						console.error("Failed to restore media item on undo:", error);
					});
			});
		}

		for (const scene of this.savedScenes ?? []) {
			if (scene.id === editor.scenes.getActiveSceneOrNull()?.id) editor.timeline.updateTracks(scene.tracks);
			else editor.scenes.updateSceneTracks({ tracks: scene.tracks, sceneId: scene.id });
		}
	}
}
