import type { BackgroundParameters } from "@/effects/definitions/background";
import { createCanvasSurface } from "./canvas-utils";

export interface PersonMask {
	data: Float32Array;
	width: number;
	height: number;
}

function clamp({ value, min = 0, max = 1 }: { value: number; min?: number; max?: number }): number {
	return Math.min(max, Math.max(min, value));
}

/**
 * Mask choke: the 256×256 mask is upscaled onto a 1080×1920 frame, so its soft edge spills past the person. Below
 * CHOKE_LOW a pixel is background, above CHOKE_HIGH it is the person, with a smooth step between. Without it the
 * half-confident band of wall stayed undimmed and showed as a light halo around the head and shoulders (2 Dec 2026).
 */
export const CHOKE_LOW = 0.45;
export const CHOKE_HIGH = 0.85;

export function chokeMask({ probability }: { probability: number }): number {
	const t = clamp({ value: (probability - CHOKE_LOW) / (CHOKE_HIGH - CHOKE_LOW) });
	return t * t * (3 - 2 * t);
}

/** Bilinear, pixel-centred sampling preserves soft hair/edge probabilities. */
export function samplePersonMask({ mask, x, y }: { mask: PersonMask; x: number; y: number }): number {
	const px = clamp({ value: x * mask.width - 0.5, max: mask.width - 1 });
	const py = clamp({ value: y * mask.height - 0.5, max: mask.height - 1 });
	const x0 = Math.floor(px);
	const y0 = Math.floor(py);
	const x1 = Math.min(x0 + 1, mask.width - 1);
	const y1 = Math.min(y0 + 1, mask.height - 1);
	const tx = px - x0;
	const ty = py - y0;
	const top = mask.data[y0 * mask.width + x0] * (1 - tx) + mask.data[y0 * mask.width + x1] * tx;
	const bottom = mask.data[y1 * mask.width + x0] * (1 - tx) + mask.data[y1 * mask.width + x1] * tx;
	const value = top * (1 - ty) + bottom * ty;
	return Number.isFinite(value) ? clamp({ value }) : 0;
}

/** Original alpha is retained. Grade subject/background independently, then mix. */
export function compositeBackgroundPixels({
	source, blurred, mask, width, height, params,
}: {
	source: Uint8ClampedArray;
	blurred: Uint8ClampedArray;
	mask: PersonMask;
	width: number;
	height: number;
	params: BackgroundParameters;
}): Uint8ClampedArray {
	if (source.length !== width * height * 4 || blurred.length !== source.length ||
		mask.width < 1 || mask.height < 1 || mask.data.length !== mask.width * mask.height) {
		throw new Error("Background composite dimensions do not match");
	}
	const output = new Uint8ClampedArray(source.length);
	const exposure = 2 ** params.subjectExposure;
	const contrast = 1 + params.subjectContrast;
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const i = (y * width + x) * 4;
			const alpha = chokeMask({ probability: samplePersonMask({ mask, x: (x + 0.5) / width, y: (y + 0.5) / height }) });
			const grey = blurred[i] * 0.2126 + blurred[i + 1] * 0.7152 + blurred[i + 2] * 0.0722;
			for (let c = 0; c < 3; c++) {
				const background = (blurred[i + c] * (1 - params.desaturate) + grey * params.desaturate) * (1 - params.dim);
				const subject = clamp({ value: (source[i + c] / 255 * exposure - 0.5) * contrast + 0.5 }) * 255;
				output[i + c] = subject * alpha + background * (1 - alpha);
			}
			// Person mask as alpha matte: remove 1 drops background pixels, remove 0 keeps the source alpha.
			output[i + 3] = source[i + 3] * (1 - params.remove * (1 - alpha));
		}
	}
	return output;
}

/** Shared CPU/canvas stage, before the normal WASM effects and transforms. */
export function compositeBackground({
	source, mask, params,
}: {
	source: OffscreenCanvas;
	mask: PersonMask;
	params: BackgroundParameters;
}): OffscreenCanvas {
	const { width, height } = source;
	const originalContext = source.getContext("2d");
	if (!originalContext) throw new Error("Background effect needs a 2D source");
	const original = originalContext.getImageData(0, 0, width, height);
	const { canvas, context } = createCanvasSurface({ width, height });
	// Pad with edge pixels so the Gaussian does not darken the image perimeter.
	const radius = params.blur * 32 * Math.min(width, height) / 1080;
	if (radius > 0) {
		if (!("filter" in context)) throw new Error("Background blur requires Canvas 2D filter support");
		const pad = Math.ceil(radius * 3);
		const padded = createCanvasSurface({ width: width + pad * 2, height: height + pad * 2 });
		padded.context.drawImage(source, pad, pad);
		padded.context.drawImage(source, 0, 0, width, 1, pad, 0, width, pad);
		padded.context.drawImage(source, 0, height - 1, width, 1, pad, height + pad, width, pad);
		padded.context.drawImage(padded.canvas, pad, 0, 1, padded.canvas.height, 0, 0, pad, padded.canvas.height);
		padded.context.drawImage(padded.canvas, width + pad - 1, 0, 1, padded.canvas.height, width + pad, 0, pad, padded.canvas.height);
		context.filter = `blur(${radius}px)`;
		context.drawImage(padded.canvas, -pad, -pad);
		context.filter = "none";
	} else {
		context.drawImage(source, 0, 0);
	}
	const blurred = context.getImageData(0, 0, width, height);
	const pixels = compositeBackgroundPixels({ source: original.data, blurred: blurred.data, mask, width, height, params });
	original.data.set(pixels);
	context.putImageData(original, 0, 0);
	return canvas;
}
