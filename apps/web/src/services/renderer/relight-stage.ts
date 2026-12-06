import { resolveRelightParameters } from "@/effects/definitions/relight";
import type { ParamValues } from "@/params";
import { relightPixels } from "@/relight/shading";
import { getPersonMaskForFrame } from "./background-stage";
import { createCanvasSurface } from "./canvas-utils";

/**
 * Shared CPU/canvas stage, run right after background separation and before the
 * WASM compositor. Shares the per-frame person mask cache with the background
 * stage, so a clip with both effects infers segmentation once.
 */
export async function renderRelightStage({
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
	// Freeze the pixels this call relights, before the shared mask await.
	snapshot.context.drawImage(source, 0, 0);
	const mask = await getPersonMaskForFrame({ source, file, frameTime });
	const frame = snapshot.context.getImageData(0, 0, width, height);
	const pixels = relightPixels({
		rgba: frame.data,
		width,
		height,
		mask,
		params: resolveRelightParameters({ params }),
	});
	frame.data.set(pixels);
	snapshot.context.putImageData(frame, 0, 0);
	return snapshot.canvas;
}
