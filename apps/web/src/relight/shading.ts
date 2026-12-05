import type { RelightParameters } from "@/effects/definitions/relight";
import {
	chokeMask,
	samplePersonMask,
	type PersonMask,
} from "@/services/renderer/background-composite";

/**
 * 2D relighting maths, ported from the technique used in open-source portrait
 * relight demos: the blurred person mask is treated as a height field, so its
 * gradient is a cheap pseudo surface normal. No model, no GPU — plain arrays so
 * the canvas stage and the tests share one implementation.
 *
 * Normals are in screen axes with +y up: nx > 0 faces right, ny > 0 faces the
 * top of the frame, nz > 0 faces the camera.
 */
export interface RelightNormals {
	nx: Float32Array;
	ny: Float32Array;
	nz: Float32Array;
	width: number;
	height: number;
}

/** Gradient gain: the mask is a fixed low-resolution field, so scale the slope up to a usable normal. */
const NORMAL_GAIN_PER_PIXEL = 1 / 16;

/** Separable box blur with edge clamping, run three times to approximate a Gaussian. */
function boxBlurPass({
	input,
	width,
	height,
	radius,
	horizontal,
}: {
	input: Float32Array;
	width: number;
	height: number;
	radius: number;
	horizontal: boolean;
}): Float32Array {
	const output = new Float32Array(input.length);
	const span = radius * 2 + 1;
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			let sum = 0;
			for (let offset = -radius; offset <= radius; offset++) {
				const sx = horizontal
					? Math.min(width - 1, Math.max(0, x + offset))
					: x;
				const sy = horizontal
					? y
					: Math.min(height - 1, Math.max(0, y + offset));
				sum += input[sy * width + sx];
			}
			output[y * width + x] = sum / span;
		}
	}
	return output;
}

/** Soft edge for the shading ramp: a gently blurred mask gives smooth normals instead of a cut-out. */
export function blurMask({
	mask,
	radius,
}: {
	mask: PersonMask;
	radius: number;
}): PersonMask {
	const safeRadius = Math.max(0, Math.round(radius));
	if (safeRadius < 1) {
		return {
			data: new Float32Array(mask.data),
			width: mask.width,
			height: mask.height,
		};
	}
	let data: Float32Array = new Float32Array(mask.data);
	for (let pass = 0; pass < 3; pass++) {
		data = boxBlurPass({
			input: data,
			width: mask.width,
			height: mask.height,
			radius: safeRadius,
			horizontal: true,
		});
		data = boxBlurPass({
			input: data,
			width: mask.width,
			height: mask.height,
			radius: safeRadius,
			horizontal: false,
		});
	}
	return { data, width: mask.width, height: mask.height };
}

/** Central differences of the blurred mask, negated in x/fed upright in y so normals point out of the subject. */
export function normalsFromMask({
	mask,
}: {
	mask: PersonMask;
}): RelightNormals {
	const { width, height, data } = mask;
	const nx = new Float32Array(width * height);
	const ny = new Float32Array(width * height);
	const nz = new Float32Array(width * height);
	const gain = 1 + width * NORMAL_GAIN_PER_PIXEL;
	for (let y = 0; y < height; y++) {
		const up = Math.max(0, y - 1);
		const down = Math.min(height - 1, y + 1);
		for (let x = 0; x < width; x++) {
			const left = Math.max(0, x - 1);
			const right = Math.min(width - 1, x + 1);
			const gradientX = (data[y * width + right] - data[y * width + left]) / 2;
			const gradientY = (data[down * width + x] - data[up * width + x]) / 2;
			let normalX = -gradientX * gain;
			let normalY = gradientY * gain;
			const length = Math.hypot(normalX, normalY);
			if (length >= 1) {
				normalX /= length;
				normalY /= length;
			}
			const index = y * width + x;
			nx[index] = normalX;
			ny[index] = normalY;
			nz[index] = length >= 1 ? 0 : Math.sqrt(1 - length * length);
		}
	}
	return { nx, ny, nz, width, height };
}

/** Lambert term for a light from `angle`, optionally weighted to the rim only (1 - |N.z|). */
export function lightAt({
	nx,
	ny,
	nz,
	angle,
	rim,
}: {
	nx: number;
	ny: number;
	nz: number;
	angle: number;
	rim: boolean;
}): number {
	const radians = (angle * Math.PI) / 180;
	const lightX = Math.cos(radians);
	const lightY = -Math.sin(radians);
	const lightZ = 0.6;
	const length = Math.hypot(lightX, lightY, lightZ);
	const lambert = Math.max(
		0,
		(nx * lightX + ny * lightY + nz * lightZ) / length,
	);
	const value = rim ? lambert * (1 - Math.abs(nz)) : lambert;
	return Math.min(1, Math.max(0, value));
}

/**
 * Relights the subject and leaves every background pixel byte-identical. The
 * light is white nudged by warmth (max 0.25 per channel), softened by reducing
 * contrast, and the subject can also be exposed up or down in stops.
 */
export function relightPixels({
	rgba,
	width,
	height,
	mask,
	params,
}: {
	rgba: Uint8ClampedArray;
	width: number;
	height: number;
	mask: PersonMask;
	params: RelightParameters;
}): Uint8ClampedArray {
	if (
		rgba.length !== width * height * 4 ||
		mask.width < 1 ||
		mask.height < 1 ||
		mask.data.length !== mask.width * mask.height
	) {
		throw new Error("Relight dimensions do not match");
	}
	const normals = normalsFromMask({
		mask: blurMask({ mask, radius: Math.round(params.softness * 8) }),
	});
	const exposure = 2 ** params.ambient;
	const contrast = 1 - params.softness * 0.5;
	const shift = Math.max(-1, Math.min(1, params.warmth)) * 0.25;
	const colour = [1 + shift, 1, 1 - shift];
	const output = new Uint8ClampedArray(rgba.length);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const index = (y * width + x) * 4;
			output[index + 3] = rgba[index + 3];
			const weight = chokeMask({
				probability: samplePersonMask({
					mask,
					x: (x + 0.5) / width,
					y: (y + 0.5) / height,
				}),
			});
			if (weight <= 0) {
				output[index] = rgba[index];
				output[index + 1] = rgba[index + 1];
				output[index + 2] = rgba[index + 2];
				continue;
			}
			const normalIndex =
				Math.min(
					mask.height - 1,
					Math.floor(((y + 0.5) / height) * mask.height),
				) *
					mask.width +
				Math.min(mask.width - 1, Math.floor(((x + 0.5) / width) * mask.width));
			const light = lightAt({
				nx: normals.nx[normalIndex],
				ny: normals.ny[normalIndex],
				nz: normals.nz[normalIndex],
				angle: params.angle,
				rim: params.rim,
			});
			const amount = params.strength * light * contrast * 255;
			for (let channel = 0; channel < 3; channel++) {
				const source = rgba[index + channel];
				const lit = source * exposure + amount * colour[channel];
				output[index + channel] = source * (1 - weight) + lit * weight;
			}
		}
	}
	return output;
}
