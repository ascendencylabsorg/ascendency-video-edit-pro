import { resolveBackgroundParameters } from "@/effects/definitions/background";
import type { ParamValues } from "@/params";
import { compositeBackground, type PersonMask } from "./background-composite";
import { createCanvasSurface } from "./canvas-utils";

// Weak file identity prevents collisions between projects/replaced media. Each
// file retains at most 16 low-resolution masks; no decoded video frames persist.
let masksByFile = new WeakMap<File, Map<string, Promise<PersonMask>>>();

export function clearBackgroundMaskCache(): void {
	masksByFile = new WeakMap();
}

export async function renderBackgroundStage({
	source, file, frameTime, params,
}: {
	source: HTMLCanvasElement | OffscreenCanvas;
	file: File;
	frameTime: number;
	params: ParamValues;
}): Promise<OffscreenCanvas> {
	const { width, height } = source;
	const snapshot = createCanvasSurface({ width, height });
	// Decoder canvases are pooled. Freeze pixels before model download/inference.
	snapshot.context.drawImage(source, 0, 0);
	let masks = masksByFile.get(file);
	if (!masks) {
		masks = new Map();
		masksByFile.set(file, masks);
	}
	const key = `${frameTime}:${width}x${height}`;
	let pending = masks.get(key);
	if (!pending) {
		pending = import("@/services/segmentation/person-segmentation").then(({ segmentPerson }) =>
			segmentPerson({ source: snapshot.canvas, width, height }),
		);
		masks.set(key, pending);
		if (masks.size > 16) {
			const oldest = masks.keys().next().value;
			if (oldest !== undefined) masks.delete(oldest);
		}
	}
	try {
		const mask = await pending;
		return compositeBackground({ source: snapshot.canvas, mask, params: resolveBackgroundParameters(params) });
	} catch (error) {
		masks.delete(key);
		// Never silently export an untreated frame on inference/download failure.
		throw new Error("Background separation failed; frame was not rendered", { cause: error });
	}
}
