import { applyPalette, createGifEncoder, quantize } from "./gif-encoder";

const GIF_FPS = 12;
const GIF_DELAY_CS = 8;
const GIF_MAX_WIDTH = 480;
const GIF_MAX_FRAMES = 180;

export type GifPlan = {
	width: number;
	height: number;
	fps: typeof GIF_FPS;
	frameCount: number;
	delayCs: typeof GIF_DELAY_CS;
};

const evenDown = ({ value }: { value: number }): number =>
	value % 2 === 0 ? value : value - 1;

/** Output size and length for a GIF: at most 480 wide and 15 seconds long. */
export function gifPlan({
	width,
	height,
	durationSeconds,
}: {
	width: number;
	height: number;
	durationSeconds: number;
}): GifPlan {
	const outputWidth = Math.max(
		2,
		evenDown({ value: Math.min(GIF_MAX_WIDTH, width) }),
	);
	const scaledHeight =
		width > 0 ? Math.round((height * outputWidth) / width) : height;
	const outputHeight = Math.max(2, evenDown({ value: scaledHeight }));
	const frameCount = Math.max(
		1,
		Math.min(Math.ceil(durationSeconds * GIF_FPS), GIF_MAX_FRAMES),
	);

	return {
		width: outputWidth,
		height: outputHeight,
		fps: GIF_FPS,
		frameCount,
		delayCs: GIF_DELAY_CS,
	};
}

/**
 * Renders every frame of the plan and packs them into an animated GIF. Frames
 * come from the caller's full-size canvas; this only scales, quantises and
 * encodes them.
 */
export async function renderGif({
	renderFrameToCanvas,
	plan,
	startSeconds,
	onProgress,
	signal,
}: {
	renderFrameToCanvas: ({
		seconds,
	}: {
		seconds: number;
	}) => Promise<HTMLCanvasElement> | HTMLCanvasElement;
	plan: GifPlan;
	startSeconds: number;
	onProgress?: ({ progress }: { progress: number }) => void;
	signal?: AbortSignal;
}): Promise<Blob> {
	const encoder = createGifEncoder({ width: plan.width, height: plan.height });

	const canvas = document.createElement("canvas");
	canvas.width = plan.width;
	canvas.height = plan.height;
	const context = canvas.getContext("2d", { willReadFrequently: true });
	if (!context) {
		throw new Error("Could not make the GIF");
	}
	context.imageSmoothingEnabled = true;
	context.imageSmoothingQuality = "high";

	for (let index = 0; index < plan.frameCount; index++) {
		if (signal?.aborted) {
			throw new DOMException("GIF creation cancelled", "AbortError");
		}

		const seconds = startSeconds + index / plan.fps;
		const frame = await renderFrameToCanvas({ seconds });

		context.clearRect(0, 0, plan.width, plan.height);
		context.drawImage(frame, 0, 0, plan.width, plan.height);

		const { data } = context.getImageData(0, 0, plan.width, plan.height);
		const palette = quantize({ rgba: data });
		const indices = applyPalette({ rgba: data, palette });
		encoder.addFrame({ indices, palette, delayCs: plan.delayCs });

		onProgress?.({ progress: index / plan.frameCount });
	}

	encoder.finish();
	const bytes = encoder.bytes();
	const buffer = new ArrayBuffer(bytes.length);
	new Uint8Array(buffer).set(bytes);
	return new Blob([buffer], { type: "image/gif" });
}
