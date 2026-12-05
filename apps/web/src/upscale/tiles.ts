/**
 * Tile planning and overlap feathering for the 2x upscaler.
 *
 * The tiling and linear cross-fade follow the usual "sliding window + blended
 * seams" recipe used by open-source super-resolution tools (for example the
 * Real-ESRGAN tile pipeline, BSD-3-Clause). Only the maths is ported; the
 * weights are plain linear ramps so overlapping tiles always sum to 1.
 */

export interface TileRect {
	x: number;
	y: number;
	w: number;
	h: number;
}

/** Which sides of a tile sit against another tile rather than the image edge. */
export interface TileEdges {
	left: boolean;
	right: boolean;
	top: boolean;
	bottom: boolean;
}

/**
 * Start offsets along one axis: a constant `stride` apart, with the last tile
 * allowed to run short and be clipped at the image edge. Keeping the stride
 * constant means every adjacent pair overlaps by exactly `tile - stride`.
 */
function axisStarts({
	size,
	tile,
	stride,
}: {
	size: number;
	tile: number;
	stride: number;
}): number[] {
	// One tile when the whole axis fits; otherwise step by the stride until the
	// tile at the last start reaches the edge, so no sliver tile is added.
	const starts: number[] = [0];
	while (starts[starts.length - 1] + tile < size) {
		starts.push(starts[starts.length - 1] + stride);
	}
	return starts;
}

/**
 * Splits a width x height image into tiles a constant stride apart that cover
 * every pixel and never run past an edge. The last row/column is clipped at the
 * image edge rather than shifted back, so every adjacent pair overlaps by
 * exactly `overlap` px.
 */
export function planTiles({
	width,
	height,
	tile,
	overlap,
}: {
	width: number;
	height: number;
	tile: number;
	overlap: number;
}): TileRect[] {
	if (
		!Number.isInteger(width) ||
		!Number.isInteger(height) ||
		width <= 0 ||
		height <= 0
	) {
		throw new Error("Tiling needs a positive whole-pixel image size");
	}
	if (!Number.isInteger(tile) || tile <= 0) {
		throw new Error("Tiling needs a positive whole-pixel tile size");
	}
	if (!Number.isInteger(overlap) || overlap < 0 || overlap >= tile) {
		throw new Error(
			"Tiling overlaps must be at least 0 and smaller than the tile",
		);
	}

	const stride = tile - overlap;
	const xs = axisStarts({ size: width, tile, stride });
	const ys = axisStarts({ size: height, tile, stride });

	const tiles: TileRect[] = [];
	for (const y of ys) {
		for (const x of xs) {
			tiles.push({
				x,
				y,
				w: Math.min(tile, width - x),
				h: Math.min(tile, height - y),
			});
		}
	}
	return tiles;
}

/** Linear ramp from 0 at a feathered edge to 1 by the end of the overlap. */
function axisWeight({
	index,
	size,
	overlap,
	low,
	high,
}: {
	index: number;
	size: number;
	overlap: number;
	low: boolean;
	high: boolean;
}): number {
	let weight = 1;
	if (low) {
		weight = Math.min(weight, (index + 0.5) / overlap);
	}
	if (high) {
		weight = Math.min(weight, (size - index - 0.5) / overlap);
	}
	return weight;
}

/**
 * One weight per pixel of a tile, 0 at a feathered inner edge and 1 elsewhere.
 * The half-pixel ramps make two neighbouring tiles' weights sum to exactly 1
 * across their overlap; image-edge sides are never feathered. Weights are
 * multiplied per axis, so the four tiles meeting at a corner also sum to 1.
 */
export function blendWeights({
	w,
	h,
	overlap,
	edges,
}: {
	w: number;
	h: number;
	overlap: number;
	edges: TileEdges;
}): Float32Array {
	if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0) {
		throw new Error("Blending needs a positive whole-pixel tile size");
	}

	const weights = new Float32Array(w * h);
	if (overlap <= 0) {
		weights.fill(1);
		return weights;
	}

	for (let y = 0; y < h; y += 1) {
		const wy = axisWeight({
			index: y,
			size: h,
			overlap,
			low: edges.top,
			high: edges.bottom,
		});
		for (let x = 0; x < w; x += 1) {
			const wx = axisWeight({
				index: x,
				size: w,
				overlap,
				low: edges.left,
				high: edges.right,
			});
			weights[y * w + x] = wx * wy;
		}
	}
	return weights;
}
