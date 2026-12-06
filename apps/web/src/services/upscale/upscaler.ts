/**
 * 2x image upscaling with Swin2SR in the browser.
 *
 * Model: Xenova/swin2SR-classical-sr-x2-64 (Apache-2.0), the ONNX port of the
 * Swin2SR classical super-resolution network. It runs through
 * @huggingface/transformers' "image-to-image" pipeline, loaded exactly like
 * services/segmentation/person-segmentation.ts: locally served /ort/ WASM,
 * single thread, fp32.
 * https://huggingface.co/Xenova/swin2SR-classical-sr-x2-64
 * https://github.com/mv-lab/swin2sr (Apache-2.0)
 *
 * Swin2SR is slow on large inputs, so the image is cut into 128 px tiles with a
 * 16 px overlap, each tile is upscaled on its own, and the overlaps are
 * cross-faded with src/upscale/tiles.ts so no seams show.
 */
import type { AllTasks, RawImage } from "@huggingface/transformers";
import { blendWeights, planTiles, type TileRect } from "@/upscale/tiles";

export const UPSCALE_MODEL = {
	id: "Xenova/swin2SR-classical-sr-x2-64",
	// The model page's current commit could not be looked up from this offline
	// build, so the revision stays "main" until it can be pinned.
	revision: "main",
	license: "Apache-2.0",
	scale: 2,
} as const;

export const UPSCALE_TILE = 128;
export const UPSCALE_OVERLAP = 16;
export const MAX_UPSCALE_SIDE = 2048;

type Runtime = typeof import("@huggingface/transformers");
type UpscalePipeline = AllTasks["image-to-image"];
interface Upscaler {
	runtime: Runtime;
	upscale: UpscalePipeline;
}

let loading: Promise<Upscaler> | undefined;

async function loadUpscaler(): Promise<Upscaler> {
	const runtime = await import("@huggingface/transformers");
	// Same runtime setup as person segmentation and transcription: the ORT
	// files are served from /ort/, single-thread WASM needs no cross-origin
	// isolation, and no remote script is fetched.
	if (runtime.env.backends.onnx.wasm) {
		runtime.env.backends.onnx.wasm.wasmPaths = "/ort/";
		runtime.env.backends.onnx.wasm.numThreads = 1;
	}
	runtime.env.allowLocalModels = false;
	const upscale = await runtime.pipeline("image-to-image", UPSCALE_MODEL.id, {
		revision: UPSCALE_MODEL.revision,
		dtype: "fp32",
		device: "wasm",
		session_options: { logSeverityLevel: 3 },
	});
	return { runtime, upscale };
}

function getUpscaler(): Promise<Upscaler> {
	if (!loading) {
		loading = loadUpscaler().catch((error: unknown) => {
			loading = undefined;
			throw error;
		});
	}
	return loading;
}

/** Copies one tile out of the source pixels so the model never sees the whole image. */
function readTile({
	image,
	tile,
}: {
	image: ImageData;
	tile: TileRect;
}): Uint8ClampedArray {
	const data = new Uint8ClampedArray(tile.w * tile.h * 4);
	for (let row = 0; row < tile.h; row += 1) {
		const from = ((tile.y + row) * image.width + tile.x) * 4;
		data.set(image.data.subarray(from, from + tile.w * 4), row * tile.w * 4);
	}
	return data;
}

/** 2x the tile, cropped back to exactly twice its size (the processor pads). */
function readUpscaledTile({
	output,
	tile,
}: {
	output: RawImage;
	tile: TileRect;
}): { data: Uint8ClampedArray; width: number; height: number } {
	const width = tile.w * UPSCALE_MODEL.scale;
	const height = tile.h * UPSCALE_MODEL.scale;
	if (output.width < width || output.height < height) {
		throw new Error("The upscale model returned an unexpectedly small image");
	}

	const rgba = output.rgba();
	if (rgba.width === width && rgba.height === height) {
		return {
			data:
				rgba.data instanceof Uint8ClampedArray
					? rgba.data
					: new Uint8ClampedArray(rgba.data),
			width,
			height,
		};
	}

	// The Swin2SR processor pads to a multiple of its window, so crop the
	// top-left back to the tile's real 2x size before blending.
	const data = new Uint8ClampedArray(width * height * 4);
	for (let row = 0; row < height; row += 1) {
		const from = row * rgba.width * 4;
		data.set(rgba.data.subarray(from, from + width * 4), row * width * 4);
	}
	return { data, width, height };
}

/**
 * Upscales an image 2x. Refuses anything longer than 2048 px on either side so
 * a slow model call can never be started on a huge photo. Progress is reported
 * once per finished tile, and `signal` aborts between tiles.
 */
export async function upscaleImage({
	image,
	signal,
	onProgress,
}: {
	image: ImageData;
	signal?: AbortSignal;
	onProgress?: (fraction: number) => void;
}): Promise<ImageData> {
	const longSide = Math.max(image.width, image.height);
	if (longSide > MAX_UPSCALE_SIDE) {
		throw new Error(
			`Upscale works up to ${MAX_UPSCALE_SIDE} px; this image is ${image.width} x ${image.height}`,
		);
	}

	const tiles = planTiles({
		width: image.width,
		height: image.height,
		tile: UPSCALE_TILE,
		overlap: UPSCALE_OVERLAP,
	});
	const width = image.width * UPSCALE_MODEL.scale;
	const height = image.height * UPSCALE_MODEL.scale;
	const accumulators = new Float32Array(width * height * 4);
	const totals = new Float32Array(width * height);

	const { runtime, upscale } = await getUpscaler();
	for (let index = 0; index < tiles.length; index += 1) {
		if (signal?.aborted) {
			throw new DOMException("Aborted", "AbortError");
		}

		const tile = tiles[index];
		const tileData = readTile({ image, tile });
		const input = new runtime.RawImage(tileData, tile.w, tile.h, 4);
		const result = await upscale(input);
		const output = Array.isArray(result) ? result[0] : result;
		if (!output) {
			throw new Error("The upscale model returned no image");
		}

		const scaled = readUpscaledTile({ output, tile });
		const weights = blendWeights({
			w: scaled.width,
			h: scaled.height,
			overlap: UPSCALE_OVERLAP * UPSCALE_MODEL.scale,
			edges: {
				left: tile.x > 0,
				top: tile.y > 0,
				right: tile.x + tile.w < image.width,
				bottom: tile.y + tile.h < image.height,
			},
		});

		const destX = tile.x * UPSCALE_MODEL.scale;
		const destY = tile.y * UPSCALE_MODEL.scale;
		for (let row = 0; row < scaled.height; row += 1) {
			const destRow = (destY + row) * width + destX;
			const weightRow = row * scaled.width;
			for (let column = 0; column < scaled.width; column += 1) {
				const weight = weights[weightRow + column];
				const dest = destRow + column;
				const source = (weightRow + column) * 4;
				accumulators[dest * 4] += scaled.data[source] * weight;
				accumulators[dest * 4 + 1] += scaled.data[source + 1] * weight;
				accumulators[dest * 4 + 2] += scaled.data[source + 2] * weight;
				accumulators[dest * 4 + 3] += scaled.data[source + 3] * weight;
				totals[dest] += weight;
			}
		}

		onProgress?.((index + 1) / tiles.length);
	}

	const data = new Uint8ClampedArray(width * height * 4);
	for (let pixel = 0; pixel < totals.length; pixel += 1) {
		const total = totals[pixel];
		if (total <= 0) continue;
		data[pixel * 4] = Math.round(accumulators[pixel * 4] / total);
		data[pixel * 4 + 1] = Math.round(accumulators[pixel * 4 + 1] / total);
		data[pixel * 4 + 2] = Math.round(accumulators[pixel * 4 + 2] / total);
		data[pixel * 4 + 3] = Math.round(accumulators[pixel * 4 + 3] / total);
	}

	return new ImageData(data, width, height);
}
