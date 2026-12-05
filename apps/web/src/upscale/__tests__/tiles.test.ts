import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import type { RawImage } from "@huggingface/transformers";
import { blendWeights, planTiles } from "../tiles";

type PixelData = Uint8ClampedArray | Uint8Array;

/**
 * Stand-in for the ONNX runtime. The upscaler loads it lazily, so registering
 * the mock here means no model is ever downloaded and a fake 2x model runs
 * instead: it repeats every pixel into a 2x2 block.
 */
class FakeRawImage {
	data: Uint8ClampedArray;
	width: number;
	height: number;
	channels: 1 | 2 | 3 | 4;

	constructor(
		...[data, width, height, channels]: [
			PixelData,
			number,
			number,
			1 | 2 | 3 | 4,
		]
	) {
		this.data =
			data instanceof Uint8ClampedArray ? data : new Uint8ClampedArray(data);
		this.width = width;
		this.height = height;
		this.channels = channels;
	}

	rgba() {
		if (this.channels === 4) return this;
		const data = new Uint8ClampedArray(this.width * this.height * 4);
		for (let index = 0; index < this.width * this.height; index += 1) {
			data[index * 4] = this.data[index * 3];
			data[index * 4 + 1] = this.data[index * 3 + 1];
			data[index * 4 + 2] = this.data[index * 3 + 2];
			data[index * 4 + 3] = 255;
		}
		return new FakeRawImage(data, this.width, this.height, 4);
	}
}

function fakeUpscale({ image }: { image: RawImage }): FakeRawImage {
	const source = image.data;
	const data = new Uint8ClampedArray(image.width * 2 * image.height * 2 * 4);
	for (let y = 0; y < image.height * 2; y += 1) {
		for (let x = 0; x < image.width * 2; x += 1) {
			const from = (Math.floor(y / 2) * image.width + Math.floor(x / 2)) * 4;
			const to = (y * image.width * 2 + x) * 4;
			data[to] = source[from];
			data[to + 1] = source[from + 1];
			data[to + 2] = source[from + 2];
			data[to + 3] = source[from + 3];
		}
	}
	return new FakeRawImage(data, image.width * 2, image.height * 2, 4);
}

mock.module("@huggingface/transformers", () => ({
	env: { backends: { onnx: { wasm: {} } }, allowLocalModels: true },
	RawImage: FakeRawImage,
	pipeline: async () => (image: RawImage) => fakeUpscale({ image }),
}));

/** ImageData is a browser global; the test environment has none. */
class FakeImageData {
	data: Uint8ClampedArray;
	width: number;
	height: number;

	constructor(...[data, width, height]: [Uint8ClampedArray, number, number]) {
		this.data = data;
		this.width = width;
		this.height = height;
	}
}

const originalImageData = Object.getOwnPropertyDescriptor(
	globalThis,
	"ImageData",
);

beforeAll(() => {
	Object.defineProperty(globalThis, "ImageData", {
		value: FakeImageData,
		configurable: true,
		writable: true,
	});
});

afterAll(() => {
	if (originalImageData) {
		Object.defineProperty(globalThis, "ImageData", originalImageData);
	} else {
		delete (globalThis as { ImageData?: unknown }).ImageData;
	}
});

describe("planTiles", () => {
	test("covers every pixel of 300x200 and keeps every tile inside", () => {
		const width = 300;
		const height = 200;
		const tiles = planTiles({ width, height, tile: 128, overlap: 16 });
		const covered = new Uint8Array(width * height);

		for (const tile of tiles) {
			expect(tile.x).toBeGreaterThanOrEqual(0);
			expect(tile.y).toBeGreaterThanOrEqual(0);
			expect(tile.w).toBeGreaterThan(0);
			expect(tile.h).toBeGreaterThan(0);
			expect(tile.x + tile.w).toBeLessThanOrEqual(width);
			expect(tile.y + tile.h).toBeLessThanOrEqual(height);

			for (let y = tile.y; y < tile.y + tile.h; y += 1) {
				covered.fill(1, y * width + tile.x, y * width + tile.x + tile.w);
			}
		}

		expect(covered.every((value) => value === 1)).toBe(true);
		expect(tiles.length).toBeGreaterThan(1);
	});

	test("a 100x100 image is one tile", () => {
		expect(
			planTiles({ width: 100, height: 100, tile: 128, overlap: 16 }),
		).toEqual([{ x: 0, y: 0, w: 100, h: 100 }]);
	});

	test("uses a constant stride and clips the last tile at the edge", () => {
		const tiles = planTiles({
			width: 300,
			height: 200,
			tile: 128,
			overlap: 16,
		});
		const row = tiles.filter((tile) => tile.y === 0);

		// 300 px with tile 128 / overlap 16 strides by 112: the third tile
		// starts at 224 and is clipped to 76 px instead of shifting back.
		expect(row.map((tile) => tile.x)).toEqual([0, 112, 224]);
		expect(row.map((tile) => tile.w)).toEqual([128, 128, 76]);

		// Every adjacent pair therefore overlaps by exactly `overlap`.
		for (let index = 1; index < row.length; index += 1) {
			const previous = row[index - 1];
			const current = row[index];
			expect(previous.x + previous.w - current.x).toBe(16);
		}
	});

	test("rejects overlaps that are not smaller than the tile", () => {
		expect(() =>
			planTiles({ width: 10, height: 10, tile: 8, overlap: 8 }),
		).toThrow();
	});
});

describe("blendWeights", () => {
	test("two tiles sum to 1 across their overlap", () => {
		const overlap = 4;
		const tileWidth = 8;
		const left = blendWeights({
			w: tileWidth,
			h: 1,
			overlap,
			edges: { left: false, right: true, top: false, bottom: false },
		});
		const right = blendWeights({
			w: tileWidth,
			h: 1,
			overlap,
			edges: { left: true, right: false, top: false, bottom: false },
		});

		// The right tile starts at x = tileWidth - overlap, so its first
		// `overlap` pixels sit under the left tile's last `overlap` pixels.
		for (let index = 0; index < overlap; index += 1) {
			const sum = left[tileWidth - overlap + index] + right[index];
			expect(sum).toBeCloseTo(1, 6);
		}
	});

	test("image-edge sides keep full weight", () => {
		const weights = blendWeights({
			w: 4,
			h: 4,
			overlap: 2,
			edges: { left: false, right: false, top: false, bottom: false },
		});
		expect(Array.from(weights)).toEqual(new Array(16).fill(1));
	});
});

describe("upscaleImage", () => {
	test("refuses images longer than 2048 px", async () => {
		const { upscaleImage } = await import("../../services/upscale/upscaler");
		const width = 3000;
		const height = 1000;
		const image = new ImageData(
			new Uint8ClampedArray(width * height * 4),
			width,
			height,
		);

		await expect(upscaleImage({ image })).rejects.toThrow(
			"Upscale works up to 2048 px; this image is 3000 x 1000",
		);
	});

	test("upscales a tile-spanning image 2x with a fake model", async () => {
		const { upscaleImage } = await import("../../services/upscale/upscaler");
		const width = 300;
		const height = 200;
		const data = new Uint8ClampedArray(width * height * 4);
		for (let index = 0; index < width * height; index += 1) {
			data[index * 4] = 10;
			data[index * 4 + 1] = 20;
			data[index * 4 + 2] = 30;
			data[index * 4 + 3] = 255;
		}
		const progress: number[] = [];

		const result = await upscaleImage({
			image: new ImageData(data, width, height),
			onProgress: (fraction) => progress.push(fraction),
		});

		expect([result.width, result.height]).toEqual([width * 2, height * 2]);

		// A constant-colour image must come back the same colour everywhere:
		// if any seam were mis-weighted the overlap would drift off-colour.
		let mismatched = 0;
		for (let pixel = 0; pixel < result.width * result.height; pixel += 1) {
			const offset = pixel * 4;
			if (
				result.data[offset] !== 10 ||
				result.data[offset + 1] !== 20 ||
				result.data[offset + 2] !== 30 ||
				result.data[offset + 3] !== 255
			) {
				mismatched += 1;
			}
		}
		expect(mismatched).toBe(0);
		expect(progress.at(-1)).toBe(1);
	});
	test("an image smaller than one tile is a single tile", () => {
		expect(
			planTiles({ width: 120, height: 120, tile: 128, overlap: 16 }),
		).toEqual([{ x: 0, y: 0, w: 120, h: 120 }]);
	});

	test("a size between stride and tile on one axis adds no sliver tile", () => {
		const tiles = planTiles({
			width: 300,
			height: 120,
			tile: 128,
			overlap: 16,
		});
		expect(tiles.map((tile) => tile.x)).toEqual([0, 112, 224]);
		expect(tiles.every((tile) => tile.y === 0 && tile.h === 120)).toBe(true);
		expect(tiles[2].w).toBe(76);
	});
});
