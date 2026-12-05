import type { EditorCore } from "@/core";
import { processMediaAssets } from "@/media/processing";
import { AddMediaAssetCommand } from "@/commands/media";
import { UpdateElementsCommand } from "@/commands/timeline";
import { BatchCommand } from "@/commands";
import type { TimelineElement } from "@/timeline/types";
import {
	REPLACE_REFUSAL_MESSAGES,
	replacementPatch,
} from "@/timeline/replace-media";

export const REPLACE_ACCEPT: Record<"video" | "image", string> = {
	video: "video/*",
	image: "image/*",
};

/**
 * Swaps a clip's source for a file picked from the computer. The new file joins the project's media and the clip
 * keeps its edits; both changes are one undo step. A refused replace adds nothing to the media library.
 */
export async function replaceElementFromFile({
	editor,
	trackId,
	element,
	file,
}: {
	editor: EditorCore;
	trackId: string;
	element: TimelineElement;
	file: File;
}): Promise<{ ok: true; name: string } | { ok: false; message: string }> {
	const project = editor.project.getActive();
	if (!project) return { ok: false, message: "No project is open" };

	const [processed] = await processMediaAssets({ files: [file] });
	if (!processed) return { ok: false, message: "That file could not be read" };

	const addCmd = new AddMediaAssetCommand({
		projectId: project.metadata.id,
		asset: processed,
	});

	const result = replacementPatch({
		element,
		asset: { ...processed, id: addCmd.getAssetId() },
	});
	if ("refused" in result) {
		return { ok: false, message: REPLACE_REFUSAL_MESSAGES[result.refused] };
	}

	editor.command.execute({
		command: new BatchCommand([
			addCmd,
			new UpdateElementsCommand({
				updates: [{ trackId, elementId: element.id, patch: result.patch }],
			}),
		]),
	});

	return { ok: true, name: processed.name };
}
