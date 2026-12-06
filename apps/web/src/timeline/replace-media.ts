import type { MediaAsset } from "@/media/types";
import { toElementDurationTicks } from "@/timeline/creation";
import type { TimelineElement } from "@/timeline/types";
import { mediaTime } from "@/wasm";

export type ReplaceRefusal =
	"different-kind" | "unknown-length" | "speed-changed";

export const REPLACE_REFUSAL_MESSAGES: Record<ReplaceRefusal, string> = {
	"different-kind":
		"Replace needs the same kind of file: a video for a video clip, an image for an image clip",
	"unknown-length":
		"That video's length is not known yet. Try again when it has loaded",
	"speed-changed": "Set this clip back to normal speed before replacing it",
};

/**
 * Patch that swaps the source of a clip for another asset, keeping everything
 * else (start time, params, effects, masks, transitions) untouched.
 */
export function replacementPatch({
	element,
	asset,
}: {
	element: TimelineElement;
	asset: MediaAsset;
}): { patch: Partial<TimelineElement> } | { refused: ReplaceRefusal } {
	if (element.type === "video") {
		if (asset.type !== "video") return { refused: "different-kind" };
		if (element.retime) return { refused: "speed-changed" };
		if (asset.duration === undefined || asset.duration <= 0) {
			return { refused: "unknown-length" };
		}

		const assetTicks = toElementDurationTicks({ seconds: asset.duration });
		const newDuration = mediaTime({
			ticks: Math.min(element.duration, assetTicks),
		});

		return {
			patch: {
				mediaId: asset.id,
				name: asset.name,
				duration: newDuration,
				trimStart: mediaTime({ ticks: 0 }),
				trimEnd: mediaTime({ ticks: assetTicks - newDuration }),
				sourceDuration: mediaTime({ ticks: assetTicks }),
			},
		};
	}

	if (element.type === "image") {
		if (asset.type !== "image") return { refused: "different-kind" };
		return { patch: { mediaId: asset.id, name: asset.name } };
	}

	return { refused: "different-kind" };
}
