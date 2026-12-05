/**
 * GIF87a/89a writing in plain TypeScript, ported from the three pieces of
 * Matt DesLauriers' gifenc: a median-cut quantiser, a palette mapper and an
 * LZW encoder feeding a GIF89a container. Details gifenc leaves to the spec
 * (the logical screen descriptor, the Netscape loop extension, the graphic
 * control extension, local colour tables and sub-blocks) are written straight
 * from the GIF89a specification.
 */

type ColourBucket = { r: number; g: number; b: number; count: number };
type ColourBox = { colours: ColourBucket[] };

type ColourChannel = "r" | "g" | "b";

const CHANNELS: ColourChannel[] = ["r", "g", "b"];

const packedColour = ({
	r,
	g,
	b,
}: {
	r: number;
	g: number;
	b: number;
}): number => (r << 16) | (g << 8) | b;

const spreadOf = ({
	colours,
	channel,
}: {
	colours: ColourBucket[];
	channel: ColourChannel;
}): number => {
	let min = 255;
	let max = 0;
	for (const colour of colours) {
		const value = colour[channel];
		if (value < min) min = value;
		if (value > max) max = value;
	}
	return max - min;
};

/** The channel a box can be split along with the most visible result. */
const widestChannel = ({
	colours,
}: {
	colours: ColourBucket[];
}): { channel: ColourChannel; spread: number } => {
	let channel: ColourChannel = "r";
	let spread = -1;
	for (const candidate of CHANNELS) {
		const candidateSpread = spreadOf({ colours, channel: candidate });
		if (candidateSpread > spread) {
			channel = candidate;
			spread = candidateSpread;
		}
	}
	return { channel, spread };
};

/** Cuts a box in half along its widest channel, at the weighted median. */
const splitBox = ({
	box,
}: {
	box: ColourBox;
}): [ColourBox, ColourBox] | null => {
	const { channel, spread } = widestChannel({ colours: box.colours });
	if (spread === 0 || box.colours.length < 2) return null;

	const sorted = [...box.colours].sort((a, b) => a[channel] - b[channel]);
	const total = sorted.reduce((sum, colour) => sum + colour.count, 0);

	let running = 0;
	let cut = 1;
	for (let index = 0; index < sorted.length - 1; index++) {
		running += sorted[index].count;
		cut = index + 1;
		if (running * 2 >= total) break;
	}
	cut = Math.min(cut, sorted.length - 1);

	return [{ colours: sorted.slice(0, cut) }, { colours: sorted.slice(cut) }];
};

const averageColour = ({ colours }: { colours: ColourBucket[] }): number[] => {
	let r = 0;
	let g = 0;
	let b = 0;
	let total = 0;
	for (const colour of colours) {
		r += colour.r * colour.count;
		g += colour.g * colour.count;
		b += colour.b * colour.count;
		total += colour.count;
	}
	if (total === 0) return [0, 0, 0];
	return [Math.round(r / total), Math.round(g / total), Math.round(b / total)];
};

/**
 * A palette of at most `maxColors` RGB colours for a buffer of RGBA pixels.
 * An image that already has few enough colours gets exactly those colours.
 */
export function quantize({
	rgba,
	maxColors = 256,
}: {
	rgba: ArrayLike<number>;
	maxColors?: number;
}): number[][] {
	const limit = Math.max(1, Math.min(256, Math.floor(maxColors)));

	const counts = new Map<number, ColourBucket>();
	for (let index = 0; index + 3 < rgba.length; index += 4) {
		const r = rgba[index];
		const g = rgba[index + 1];
		const b = rgba[index + 2];
		const key = packedColour({ r, g, b });
		const existing = counts.get(key);
		if (existing) {
			existing.count += 1;
		} else {
			counts.set(key, { r, g, b, count: 1 });
		}
	}

	if (counts.size === 0) return [[0, 0, 0]];
	if (counts.size <= limit) {
		return [...counts.values()].map(({ r, g, b }) => [r, g, b]);
	}

	const boxes: ColourBox[] = [{ colours: [...counts.values()] }];
	while (boxes.length < limit) {
		let widestIndex = -1;
		let widestSpread = 0;
		for (let index = 0; index < boxes.length; index++) {
			const { spread } = widestChannel({ colours: boxes[index].colours });
			if (spread > widestSpread) {
				widestSpread = spread;
				widestIndex = index;
			}
		}
		if (widestIndex === -1) break;

		const split = splitBox({ box: boxes[widestIndex] });
		if (!split) break;
		boxes.splice(widestIndex, 1, split[0], split[1]);
	}

	return boxes.map((box) => averageColour({ colours: box.colours }));
}

const nearestIndex = ({
	r,
	g,
	b,
	palette,
}: {
	r: number;
	g: number;
	b: number;
	palette: number[][];
}): number => {
	let best = 0;
	let bestDistance = Number.POSITIVE_INFINITY;
	for (let index = 0; index < palette.length; index++) {
		const [pr, pg, pb] = palette[index];
		const distance = (pr - r) ** 2 + (pg - g) ** 2 + (pb - b) ** 2;
		if (distance < bestDistance) {
			bestDistance = distance;
			best = index;
			if (distance === 0) break;
		}
	}
	return best;
};

/** Palette index for every RGBA pixel: nearest colour by squared RGB distance. */
export function applyPalette({
	rgba,
	palette,
}: {
	rgba: ArrayLike<number>;
	palette: number[][];
}): Uint8Array {
	const indices = new Uint8Array(Math.floor(rgba.length / 4));
	if (palette.length === 0) return indices;

	const exact = new Map<number, number>();
	for (let index = 0; index < palette.length; index++) {
		const [r, g, b] = palette[index];
		const key = packedColour({ r, g, b });
		if (!exact.has(key)) exact.set(key, index);
	}

	const cache = new Map<number, number>();
	for (let pixel = 0; pixel < indices.length; pixel++) {
		const r = rgba[pixel * 4];
		const g = rgba[pixel * 4 + 1];
		const b = rgba[pixel * 4 + 2];
		const key = packedColour({ r, g, b });

		const exactIndex = exact.get(key);
		if (exactIndex !== undefined) {
			indices[pixel] = exactIndex;
			continue;
		}

		const cached = cache.get(key);
		if (cached !== undefined) {
			indices[pixel] = cached;
			continue;
		}

		const nearest = nearestIndex({ r, g, b, palette });
		cache.set(key, nearest);
		indices[pixel] = nearest;
	}

	return indices;
}

/**
 * GIF's variable-width LZW code stream (before sub-block splitting): codes go
 * out least-significant bit first, the code size grows from minCodeSize + 1 to
 * 12 bits, and the stream starts with a clear code and ends with an end code.
 */
export function lzwEncode({
	indices,
	minCodeSize,
}: {
	indices: ArrayLike<number>;
	minCodeSize: number;
}): Uint8Array {
	const clearCode = 1 << minCodeSize;
	const endCode = clearCode + 1;

	let codeSize = minCodeSize + 1;
	let nextCode = endCode + 1;
	let dictionary = new Map<number, number>();

	const bytes: number[] = [];
	let bitBuffer = 0;
	let bitCount = 0;

	const emit = ({ code }: { code: number }) => {
		bitBuffer |= code << bitCount;
		bitCount += codeSize;
		while (bitCount >= 8) {
			bytes.push(bitBuffer & 0xff);
			bitBuffer >>= 8;
			bitCount -= 8;
		}
	};

	emit({ code: clearCode });

	if (indices.length > 0) {
		let prefix = indices[0];
		for (let index = 1; index < indices.length; index++) {
			const value = indices[index];
			const key = prefix * 256 + value;
			const existing = dictionary.get(key);
			if (existing !== undefined) {
				prefix = existing;
				continue;
			}

			emit({ code: prefix });

			if (nextCode < 4096) {
				dictionary.set(key, nextCode);
				nextCode += 1;
				if (nextCode > 1 << codeSize && codeSize < 12) codeSize += 1;
			} else {
				emit({ code: clearCode });
				dictionary = new Map();
				nextCode = endCode + 1;
				codeSize = minCodeSize + 1;
			}

			prefix = value;
		}
		emit({ code: prefix });
	}

	emit({ code: endCode });

	if (bitCount > 0) bytes.push(bitBuffer & 0xff);
	return Uint8Array.from(bytes);
}

type GifFrame = {
	indices: ArrayLike<number>;
	palette: number[][];
	delayCs: number;
};

export type GifEncoder = {
	addFrame: ({
		indices,
		palette,
		delayCs,
	}: {
		indices: ArrayLike<number>;
		palette: number[][];
		delayCs: number;
	}) => void;
	finish: () => void;
	bytes: () => Uint8Array;
	readonly frameCount: number;
};

const NETSCAPE_APPLICATION = [
	0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30,
];

const sizeBitsFor = ({ tableSize }: { tableSize: number }): number => {
	let bits = 1;
	while (1 << bits < tableSize) bits += 1;
	return bits - 1;
};

/** Smallest power of two that holds the palette, and at least two entries. */
const tableSizeFor = ({ paletteLength }: { paletteLength: number }): number => {
	let tableSize = 2;
	while (tableSize < paletteLength && tableSize < 256) tableSize *= 2;
	return tableSize;
};

const subBlocks = ({ data }: { data: Uint8Array }): Uint8Array[] => {
	const blocks: Uint8Array[] = [];
	for (let offset = 0; offset < data.length; offset += 255) {
		const block = data.subarray(offset, offset + 255);
		blocks.push(Uint8Array.from([block.length]), block);
	}
	blocks.push(Uint8Array.from([0]));
	return blocks;
};

/**
 * A GIF89a container: no global colour table, a Netscape loop extension, and
 * per frame a graphic control extension plus an image with a local colour
 * table. `finish` writes the trailer.
 */
export function createGifEncoder({
	width,
	height,
	loop = 0,
}: {
	width: number;
	height: number;
	loop?: number;
}): GifEncoder {
	const chunks: Uint8Array[] = [];
	let frameCount = 0;
	let isFinished = false;

	chunks.push(
		Uint8Array.from([
			0x47,
			0x49,
			0x46,
			0x38,
			0x39,
			0x61,
			width & 0xff,
			(width >> 8) & 0xff,
			height & 0xff,
			(height >> 8) & 0xff,
			0x00,
			0x00,
			0x00,
		]),
	);

	chunks.push(
		Uint8Array.from([
			0x21,
			0xff,
			0x0b,
			...NETSCAPE_APPLICATION,
			0x03,
			0x01,
			loop & 0xff,
			(loop >> 8) & 0xff,
			0x00,
		]),
	);

	const addFrame = ({ indices, palette, delayCs }: GifFrame) => {
		const tableSize = tableSizeFor({ paletteLength: palette.length });
		const sizeBits = sizeBitsFor({ tableSize });

		// Graphic control extension: disposal 1 ("do not dispose"), no transparency.
		chunks.push(
			Uint8Array.from([
				0x21,
				0xf9,
				0x04,
				0x04,
				delayCs & 0xff,
				(delayCs >> 8) & 0xff,
				0x00,
				0x00,
			]),
		);

		// Image descriptor with a local colour table.
		chunks.push(
			Uint8Array.from([
				0x2c,
				0x00,
				0x00,
				0x00,
				0x00,
				width & 0xff,
				(width >> 8) & 0xff,
				height & 0xff,
				(height >> 8) & 0xff,
				0x80 | sizeBits,
			]),
		);

		const colourTable = new Uint8Array(tableSize * 3);
		for (let index = 0; index < palette.length && index < tableSize; index++) {
			const [r, g, b] = palette[index];
			colourTable[index * 3] = r;
			colourTable[index * 3 + 1] = g;
			colourTable[index * 3 + 2] = b;
		}
		chunks.push(colourTable);

		const minCodeSize = Math.max(2, sizeBits + 1);
		chunks.push(
			Uint8Array.from([minCodeSize]),
			...subBlocks({
				data: lzwEncode({ indices, minCodeSize }),
			}),
		);

		frameCount += 1;
	};

	const finish = () => {
		if (isFinished) return;
		chunks.push(Uint8Array.from([0x3b]));
		isFinished = true;
	};

	const bytes = (): Uint8Array => {
		const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
		const output = new Uint8Array(total);
		let offset = 0;
		for (const chunk of chunks) {
			output.set(chunk, offset);
			offset += chunk.length;
		}
		return output;
	};

	return {
		addFrame,
		finish,
		bytes,
		get frameCount() {
			return frameCount;
		},
	};
}
