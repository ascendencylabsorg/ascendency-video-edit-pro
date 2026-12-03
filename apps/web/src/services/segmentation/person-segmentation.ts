import type {
	PreTrainedModel,
	Processor,
} from "@huggingface/transformers";

/** Google MediaPipe weights, ONNX conversion by ONNX Community (Apache-2.0).
 * https://huggingface.co/onnx-community/mediapipe_selfie_segmentation
 * https://github.com/google-ai-edge/mediapipe/blob/master/LICENSE
 */
export const PERSON_MODEL = {
	id: "onnx-community/mediapipe_selfie_segmentation",
	revision: "be49485c8e027524be38591817fc5cd31bd9d00e",
	license: "Apache-2.0",
	sha256: "3241ac4ad8aa35bdaf33946776db29f7c283a413aa0b0dacb9483594b4531aad",
	inputSize: 256,
} as const;

export interface PersonMask {
	/** Row-major foreground probabilities, 0 = background and 1 = person. */
	data: Float32Array;
	width: number;
	height: number;
}

type Runtime = typeof import("@huggingface/transformers");
interface Segmenter {
	runtime: Runtime;
	model: PreTrainedModel;
	processor: Processor;
}

let loading: Promise<Segmenter> | undefined;

async function loadSegmenter(): Promise<Segmenter> {
	const runtime = await import("@huggingface/transformers");
	// Reuse the same locally served runtime as transcription. Single-thread WASM
	// also works without cross-origin isolation and never requires a remote script.
	if (runtime.env.backends.onnx.wasm) {
		runtime.env.backends.onnx.wasm.wasmPaths = "/ort/";
		runtime.env.backends.onnx.wasm.numThreads = 1;
	}
	runtime.env.allowLocalModels = false;
	const options = { revision: PERSON_MODEL.revision };
	const [model, processor] = await Promise.all([
		runtime.AutoModel.from_pretrained(PERSON_MODEL.id, {
			...options,
			dtype: "fp32",
			device: "wasm",
			session_options: { logSeverityLevel: 3 },
		}),
		runtime.AutoProcessor.from_pretrained(PERSON_MODEL.id, options),
	]);
	return { runtime, model, processor };
}

function getSegmenter(): Promise<Segmenter> {
	if (!loading) {
		loading = loadSegmenter().catch((error: unknown) => {
			loading = undefined;
			throw error;
		});
	}
	return loading;
}

/** Validate inference output rather than silently rendering a missing/bad mask. */
export function personMaskFromAlphas({
	data,
	dims,
}: {
	data: Float32Array;
	dims: readonly number[];
}): PersonMask {
	const [batch, channels, height, width] = dims;
	if (
		dims.length !== 4 || batch !== 1 || channels !== 1 ||
		!Number.isInteger(width) || !Number.isInteger(height) ||
		width <= 0 || height <= 0 || data.length !== width * height
	) {
		throw new Error("Person segmentation returned an unexpected mask shape");
	}
	const probabilities = new Float32Array(data.length);
	for (let index = 0; index < data.length; index++) {
		const value = data[index];
		if (!Number.isFinite(value)) {
			throw new Error("Person segmentation returned a non-finite probability");
		}
		probabilities[index] = Math.max(0, Math.min(1, value));
	}
	return { data: probabilities, width, height };
}

/** Infer one frame on-device. The caller caches by media identity and frame time.
 * There is deliberately no stale-mask fallback: export must await its own frame.
 */
export async function segmentPerson({
	source,
	width,
	height,
}: {
	source: CanvasImageSource;
	width: number;
	height: number;
}): Promise<PersonMask> {
	if (!(width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height))) {
		throw new Error("Person segmentation requires positive source dimensions");
	}
	// Snapshot before the first await: mutable video/canvas sources may advance.
	const size = PERSON_MODEL.inputSize;
	const canvas = new OffscreenCanvas(size, size);
	const context = canvas.getContext("2d", { willReadFrequently: true });
	if (!context) throw new Error("Person segmentation needs a 2D canvas");
	context.drawImage(source, 0, 0, width, height, 0, 0, size, size);
	const pixels = context.getImageData(0, 0, size, size).data;
	const { runtime, model, processor } = await getSegmenter();
	// The pinned processor uses RGB [0,1], bilinear 256x256, no padding or
	// normalization. It supplies pixel_values in the model's NCHW layout.
	const inputs = await processor(new runtime.RawImage(pixels, size, size, 4).rgb());
	let output: Record<string, unknown> | undefined;
	try {
		output = await model(inputs);
		const alphas = output?.alphas;
		if (!(alphas instanceof runtime.Tensor) || !(alphas.data instanceof Float32Array)) {
			throw new Error("Person segmentation did not return float32 alphas");
		}
		return personMaskFromAlphas({ data: alphas.data, dims: alphas.dims });
	} finally {
		for (const value of Object.values(inputs)) {
			if (value instanceof runtime.Tensor) value.dispose();
		}
		for (const value of Object.values(output ?? {})) {
			if (value instanceof runtime.Tensor) value.dispose();
		}
	}
}
