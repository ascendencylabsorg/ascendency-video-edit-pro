import type { EditorCore } from "@/core";
import { processMediaAssets } from "@/media/processing";
import { buildElementFromMedia } from "@/timeline/element-utils";
import { AddMediaAssetCommand } from "@/commands/media";
import { InsertElementCommand } from "@/commands/timeline";
import { BatchCommand, type Command } from "@/commands";
import { DEFAULT_NEW_ELEMENT_DURATION } from "@/timeline/creation";
import { mediaTimeFromSeconds, type MediaTime } from "@/wasm";

export type InsertedMediaSummary = {
	uploadedCount: number;
	assetNames: string[];
};

/**
 * Turns files into project media and places each one on the timeline at the playhead. Audio goes to an audio
 * track; images and video go to a video track. Each file is added and placed in one undoable step.
 *
 * `at` places the clips at a timeline time instead of the playhead, and `extraCommands` are run in the same undo
 * step, so a caller can e.g. resize the clip it is placing a voiceover next to.
 */
export async function insertFilesAtPlayhead({
	editor,
	files,
	at,
	extraCommands = [],
}: {
	editor: EditorCore;
	files: File[];
	at?: MediaTime;
	extraCommands?: Command[];
}): Promise<InsertedMediaSummary> {
	const activeProject = editor.project.getActive();
	if (!activeProject) throw new Error("No active project");

	const processedAssets = await processMediaAssets({ files });
	const startTime = at ?? editor.playback.getCurrentTime();
	const placedCommands: Command[] = [];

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
		placedCommands.push(new BatchCommand([addMediaCmd, insertCmd]));
	}

	if (extraCommands.length > 0) {
		// One command, one undo step: the placed media and whatever the caller changed alongside it.
		editor.command.execute({
			command: new BatchCommand([...placedCommands, ...extraCommands]),
		});
	} else {
		for (const command of placedCommands) {
			editor.command.execute({ command });
		}
	}

	return {
		uploadedCount: processedAssets.length,
		assetNames: processedAssets.map((asset) => asset.name),
	};
}
