import { createCanvasSurface } from "./canvas-utils";
import { gpuRenderer, isGpuAvailable } from "./gpu-renderer";

const PREVIEW_SIZE = 160;
const PREVIEW_IMAGE_PATH = "/effects/preview.jpg";
/** Mirrored and hue-shifted, so the two sides of a transition read apart. */
const TO_FRAME_FILTER = "hue-rotate(180deg) saturate(1.2)";

interface PreviewFrames {
	from: OffscreenCanvas;
	to: OffscreenCanvas;
}

class TransitionPreviewService {
	private frames: PreviewFrames | null = null;
	private framesSize = 0;
	private previewImageElement: HTMLImageElement | null = null;
	private onReadyCallbacks = new Set<() => void>();
	private warnedPresets = new Set<string>();

	readonly PREVIEW_SIZE = PREVIEW_SIZE;

	constructor() {
		this.loadPreviewImage();
	}

	onPreviewImageReady({ callback }: { callback: () => void }): () => void {
		this.onReadyCallbacks.add(callback);
		return () => this.onReadyCallbacks.delete(callback);
	}

	renderPreview({
		presetId,
		progress,
		targetCanvas,
	}: {
		presetId: string;
		progress: number;
		targetCanvas: HTMLCanvasElement;
	}): void {
		const size = PREVIEW_SIZE;
		const targetCtx = targetCanvas.getContext(
			"2d",
		) as CanvasRenderingContext2D | null;
		if (!targetCtx) {
			return;
		}

		targetCanvas.width = size;
		targetCanvas.height = size;

		const frames = this.getFrames({ width: size, height: size });
		if (!frames) {
			targetCtx.clearRect(0, 0, size, size);
			return;
		}

		if (!isGpuAvailable()) {
			this.drawFallback({ context: targetCtx, frames, progress, size });
			return;
		}

		try {
			const result = gpuRenderer.renderTransition({
				from: frames.from,
				to: frames.to,
				width: size,
				height: size,
				presetId,
				progress,
			});
			targetCtx.drawImage(result, 0, 0, size, size);
		} catch (error) {
			this.warnOnce({ presetId, error });
			this.drawFallback({ context: targetCtx, frames, progress, size });
		}
	}

	private drawFallback({
		context,
		frames,
		progress,
		size,
	}: {
		context: CanvasRenderingContext2D;
		frames: PreviewFrames;
		progress: number;
		size: number;
	}): void {
		const frame = progress < 0.5 ? frames.from : frames.to;
		context.clearRect(0, 0, size, size);
		context.drawImage(frame, 0, 0, size, size);
	}

	private warnOnce({
		presetId,
		error,
	}: {
		presetId: string;
		error: unknown;
	}): void {
		if (this.warnedPresets.has(presetId)) return;
		this.warnedPresets.add(presetId);
		console.warn("Failed to render transition preview", { presetId, error });
	}

	private loadPreviewImage(): void {
		if (typeof window === "undefined") return;
		const image = new Image();
		image.onload = () => {
			this.frames = null;
			for (const callback of this.onReadyCallbacks) {
				callback();
			}
		};
		image.src = PREVIEW_IMAGE_PATH;
		this.previewImageElement = image;
	}

	private getFrames({
		width,
		height,
	}: {
		width: number;
		height: number;
	}): PreviewFrames | null {
		const isImageReady =
			this.previewImageElement?.complete &&
			(this.previewImageElement.naturalWidth ?? 0) > 0;
		if (!isImageReady || !this.previewImageElement) {
			return null;
		}

		if (this.frames && this.framesSize === width) {
			return this.frames;
		}

		const image = this.previewImageElement;

		const from = createCanvasSurface({ width, height });
		drawCover({ context: from.context, image, width, height });

		const to = createCanvasSurface({ width, height });
		to.context.save();
		to.context.translate(width, 0);
		to.context.scale(-1, 1);
		to.context.filter = TO_FRAME_FILTER;
		drawCover({ context: to.context, image, width, height });
		to.context.restore();

		this.frames = { from: from.canvas, to: to.canvas };
		this.framesSize = width;
		return this.frames;
	}
}

/** Fill the frame with the image, cropping the overflowing side. */
function drawCover({
	context,
	image,
	width,
	height,
}: {
	context: OffscreenCanvasRenderingContext2D;
	image: HTMLImageElement;
	width: number;
	height: number;
}): void {
	const naturalWidth = image.naturalWidth;
	const naturalHeight = image.naturalHeight;
	const scale = Math.max(width / naturalWidth, height / naturalHeight);
	const drawWidth = naturalWidth * scale;
	const drawHeight = naturalHeight * scale;
	context.drawImage(
		image,
		(width - drawWidth) / 2,
		(height - drawHeight) / 2,
		drawWidth,
		drawHeight,
	);
}

export const transitionPreviewService = new TransitionPreviewService();
