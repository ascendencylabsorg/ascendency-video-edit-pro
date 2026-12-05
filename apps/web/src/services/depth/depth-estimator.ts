/**
 * Depth Anything V2 Small in the browser.
 *
 * Model: onnx-community/depth-anything-v2-small (Apache-2.0), the ONNX build of
 * Depth Anything V2 Small. It runs through @huggingface/transformers'
 * "depth-estimation" pipeline, loaded exactly like services/upscale/upscaler.ts:
 * locally served /ort/ WASM, single thread, fp32.
 * https://huggingface.co/onnx-community/depth-anything-v2-small
 *
 * The pipeline returns one image the size of the input, with one channel where
 * 0 is the farthest point and 255 the nearest.
 */
import type { AllTasks, RawImage } from "@huggingface/transformers";

export const DEPTH_MODEL = {
	id: "onnx-community/depth-anything-v2-small",
	revision: "main",
	license: "Apache-2.0",
} as const;

export const MAX_DEPTH_SIDE = 2048;

type Runtime = typeof import("@huggingface/transformers");
type DepthPipeline = AllTasks["depth-estimation"];

interface DepthEstimator {
	runtime: Runtime;
	depth: DepthPipeline;
}

let loading: Promise<DepthEstimator> | undefined;

async function loadDepthEstimator(): Promise<DepthEstimator> {
	const runtime = await import("@huggingface/transformers");
	// Same runtime setup as upscale, segmentation and transcription: the ORT
	// files are served from /ort/, single-thread WASM needs no cross-origin
	// isolation, and no remote script is fetched.
	if (runtime.env.backends.onnx.wasm) {
		runtime.env.backends.onnx.wasm.wasmPaths = "/ort/";
		runtime.env.backends.onnx.wasm.numThreads = 1;
	}
	runtime.env.allowLocalModels = false;
	const depth = await runtime.pipeline("depth-estimation", DEPTH_MODEL.id, {
		revision: DEPTH_MODEL.revision,
		dtype: "fp32",
		device: "wasm",
		session_options: { logSeverityLevel: 3 },
	});
	return { runtime, depth };
}

/** Loads the model once and shares the promise, retrying after a failure. */
function getDepthEstimator(): Promise<DepthEstimator> {
	if (!loading) {
		loading = loadDepthEstimator().catch((error: unknown) => {
			loading = undefined;
			throw error;
		});
	}
	return loading;
}

function throwIfAborted({ signal }: { signal?: AbortSignal }): void {
	if (signal?.aborted) {
		throw new DOMException("Aborted", "AbortError");
	}
}

/** Copies the model's one-channel depth image into one byte per pixel. */
function readDepthValues({ depth }: { depth: RawImage }): Uint8Array {
	if (depth.channels === 1) {
		return new Uint8Array(depth.data);
	}

	const values = new Uint8Array(depth.width * depth.height);
	for (let pixel = 0; pixel < values.length; pixel += 1) {
		values[pixel] = depth.data[pixel * depth.channels];
	}
	return values;
}

/**
 * Estimates depth for one picture. Refuses anything longer than 2048 px on
 * either side so a slow model call can never be started on a huge photo, and
 * `signal` aborts before the model is loaded and again once it has run.
 */
export async function estimateDepth({
	image,
	signal,
}: {
	image: ImageData;
	signal?: AbortSignal;
}): Promise<{ values: Uint8Array; width: number; height: number }> {
	const longSide = Math.max(image.width, image.height);
	if (longSide > MAX_DEPTH_SIDE) {
		throw new Error(
			`Upscale works up to ${MAX_DEPTH_SIDE} px; this image is ${image.width} x ${image.height}`,
		);
	}

	throwIfAborted({ signal });

	const { runtime, depth } = await getDepthEstimator();
	throwIfAborted({ signal });

	const input = new runtime.RawImage(image.data, image.width, image.height, 4);
	const result = await depth(input);
	const output = Array.isArray(result) ? result[0] : result;
	if (!output) {
		throw new Error("The depth model returned no depth map");
	}

	throwIfAborted({ signal });

	const { depth: map } = output;
	if (map.width !== image.width || map.height !== image.height) {
		throw new Error("The depth model returned an unexpectedly sized depth map");
	}

	return {
		values: readDepthValues({ depth: map }),
		width: map.width,
		height: map.height,
	};
}
