import type { EditorCore } from "@/core";
import { replaceElementFromFile } from "@/timeline/replace-from-file";
import type { TimelineElement } from "@/timeline/types";
import { addMediaTime, mediaTimeToSeconds } from "@/wasm";
import { REVERSE_REFUSAL_MESSAGES, reverseRefusal } from "./plan";
import { reverseVideoFile } from "./reverse-file";

/**
 * Rebuilds the clip's visible range as a reversed copy and swaps the clip onto
 * it. The new file is exactly as long as the clip, so the clip keeps its place,
 * effects and transitions, and Undo restores the forward clip in one step.
 */
export async function reverseClip({
	editor,
	trackId,
	element,
	onProgress,
	signal,
}: {
	editor: EditorCore;
	trackId: string;
	element: TimelineElement;
	onProgress?: (progress: number) => void;
	signal?: AbortSignal;
}): Promise<{ ok: true; name: string } | { ok: false; message: string }> {
	const refusal = reverseRefusal({ element });
	if (refusal) {
		return { ok: false, message: REVERSE_REFUSAL_MESSAGES[refusal] };
	}
	if (element.type !== "video") {
		return { ok: false, message: REVERSE_REFUSAL_MESSAGES["not-video"] };
	}

	const asset = editor.media
		.getAssets()
		.find((candidate) => candidate.id === element.mediaId);
	if (!asset) {
		return { ok: false, message: "The media for this clip is not available." };
	}

	const startSeconds = mediaTimeToSeconds({ time: element.trimStart });
	const endSeconds = mediaTimeToSeconds({
		time: addMediaTime({ a: element.trimStart, b: element.duration }),
	});

	const file = await reverseVideoFile({
		file: asset.file,
		startSeconds,
		endSeconds,
		onProgress,
		signal,
	});

	return replaceElementFromFile({ editor, trackId, element, file });
}
