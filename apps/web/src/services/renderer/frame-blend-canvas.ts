import { createCanvasSurface } from "./canvas-utils";

type BlendSurface = ReturnType<typeof createCanvasSurface>;

/** ONE reusable canvas per output size: blending runs once per rendered frame. */
const surfaces = new Map<string, BlendSurface>();

function getBlendSurface({
	width,
	height,
}: {
	width: number;
	height: number;
}): BlendSurface {
	const key = `${width}x${height}`;
	const existing = surfaces.get(key);
	if (existing) return existing;

	const surface = createCanvasSurface({ width, height });
	surfaces.set(key, surface);
	return surface;
}

/**
 * (1 - weight) * a + weight * b. Drawing an opaque frame at globalAlpha w with
 * source-over leaves (1 - w) of the first frame plus w of the second.
 */
export function blendFrames({
	a,
	b,
	weight,
	width,
	height,
}: {
	a: CanvasImageSource;
	b: CanvasImageSource;
	weight: number;
	width: number;
	height: number;
}): OffscreenCanvas {
	const { canvas, context } = getBlendSurface({ width, height });

	context.globalAlpha = 1;
	context.clearRect(0, 0, width, height);
	context.drawImage(a, 0, 0, width, height);
	context.globalAlpha = weight;
	context.drawImage(b, 0, 0, width, height);
	context.globalAlpha = 1;

	return canvas;
}
