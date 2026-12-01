import type { EditorCore } from "@/core";
import { processMediaAssets } from "@/media/processing";
import { buildElementFromMedia } from "@/timeline/element-utils";
import { AddMediaAssetCommand } from "@/commands/media";
import { InsertElementCommand } from "@/commands/timeline";
import { BatchCommand } from "@/commands";
import { DEFAULT_NEW_ELEMENT_DURATION } from "@/timeline/creation";
import { mediaTimeFromSeconds } from "@/wasm";

export type InsertedMediaSummary = {
	uploadedCount: number;
	assetNames: string[];
};

/**
 * Turns files into project media and places each one on the timeline at the playhead. Audio goes to an audio
 * track; images and video go to a video track. Each file is added and placed in one undoable step.
 */
export async function insertFilesAtPlayhead({
	editor,
	files,
}: {
	editor: EditorCore;
	files: File[];
}): Promise<InsertedMediaSummary> {
	const activeProject = editor.project.getActive();
	if (!activeProject) throw new Error("No active project");

	const processedAssets = await processMediaAssets({ files });
	const startTime = editor.playback.getCurrentTime();

	for (const asset of processedAssets) {
		const addMediaCmd = new AddMediaAssetCommand({
			projectId: activeProject.metadata.id,
			asset,
		});
		const assetId = addMediaCmd.getAssetId();
		const duration =
			asset.duration != null
				? mediaTimeFromSeconds({ seconds: asset.duration })
				: DEFAULT_NEW_ELEMENT_DURATION;
		const trackType = asset.type === "audio" ? "audio" : "video";

		const element = buildElementFromMedia({
			mediaId: assetId,
			mediaType: asset.type,
			name: asset.name,
			duration,
			startTime,
			buffer:
				asset.type === "audio"
					? new AudioBuffer({ length: 1, sampleRate: 44100 })
					: undefined,
		});

		const insertCmd = new InsertElementCommand({
			element,
			placement: { mode: "auto", trackType },
		});
		editor.command.execute({
			command: new BatchCommand([addMediaCmd, insertCmd]),
		});
	}

	return {
		uploadedCount: processedAssets.length,
		assetNames: processedAssets.map((asset) => asset.name),
	};
}
