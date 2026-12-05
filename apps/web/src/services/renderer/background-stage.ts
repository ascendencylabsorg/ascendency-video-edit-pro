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

/**
 * Cached person mask for one decoded frame, shared by every effect that needs
 * segmentation (background separation, relight). The snapshot freezes the
 * pooled decoder canvas before the model download/inference await.
 */
export async function getPersonMaskForFrame({
	source,
	file,
	frameTime,
}: {
	source: HTMLCanvasElement | OffscreenCanvas;
	file: File;
	frameTime: number;
}): Promise<PersonMask> {
	const { width, height } = source;
	const snapshot = createCanvasSurface({ width, height });
	snapshot.context.drawImage(source, 0, 0);
	let masks = masksByFile.get(file);
	if (!masks) {
		masks = new Map();
		masksByFile.set(file, masks);
	}
	const key = `${frameTime}:${width}x${height}`;
	let pending = masks.get(key);
	if (!pending) {
		pending = import("@/services/segmentation/person-segmentation").then(
			({ segmentPerson }) =>
				segmentPerson({ source: snapshot.canvas, width, height }),
		);
		masks.set(key, pending);
		if (masks.size > 16) {
			const oldest = masks.keys().next().value;
			if (oldest !== undefined) masks.delete(oldest);
		}
	}
	try {
		return await pending;
	} catch (error) {
		masks.delete(key);
		// Never silently export an untreated frame on inference/download failure.
		throw new Error("Background separation failed; frame was not rendered", {
			cause: error,
		});
	}
}

export async function renderBackgroundStage({
	source,
	file,
	frameTime,
	params,
}: {
	source: HTMLCanvasElement | OffscreenCanvas;
	file: File;
	frameTime: number;
	params: ParamValues;
}): Promise<OffscreenCanvas> {
	const { width, height } = source;
	const snapshot = createCanvasSurface({ width, height });
	// Freeze the pixels this call composites, before the shared mask await.
	snapshot.context.drawImage(source, 0, 0);
	const mask = await getPersonMaskForFrame({ source, file, frameTime });
	return compositeBackground({
		source: snapshot.canvas,
		mask,
		params: resolveBackgroundParameters(params),
	});
}
