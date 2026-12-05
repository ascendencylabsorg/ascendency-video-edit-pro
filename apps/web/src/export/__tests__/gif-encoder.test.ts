import { describe, expect, test } from "bun:test";
import {
	applyPalette,
	createGifEncoder,
	lzwEncode,
	quantize,
} from "../gif-encoder";

/** Reads a GIF LZW code stream (LSB-first codes, sizes from minCodeSize + 1). */
function decodeLzw({
	data,
	minCodeSize,
}: {
	data: Uint8Array;
	minCodeSize: number;
}): number[] {
	const clearCode = 1 << minCodeSize;
	const endCode = clearCode + 1;

	const table: number[][] = [];
	for (let index = 0; index < clearCode; index++) table[index] = [index];

	let codeSize = minCodeSize + 1;
	let nextCode = clearCode + 2;
	let previous: number[] | null = null;
	let bitPosition = 0;

	const readCode = (): number => {
		let code = 0;
		for (let bit = 0; bit < codeSize; bit++) {
			const byte = data[bitPosition >> 3] ?? 0;
			const value = (byte >> (bitPosition & 7)) & 1;
			code |= value << bit;
			bitPosition += 1;
		}
		return code;
	};

	const output: number[] = [];
	while (bitPosition + codeSize <= data.length * 8) {
		const code = readCode();

		if (code === clearCode) {
			table.length = clearCode + 2;
			codeSize = minCodeSize + 1;
			nextCode = clearCode + 2;
			previous = null;
			continue;
		}
		if (code === endCode) break;

		let entry = table[code];
		if (!entry) {
			if (code !== nextCode || !previous) {
				throw new Error(`Undefined LZW code ${code}`);
			}
			entry = [...previous, previous[0]];
		}

		output.push(...entry);

		if (previous) {
			table[nextCode] = [...previous, entry[0]];
			nextCode += 1;
			if (nextCode === 1 << codeSize && codeSize < 12) codeSize += 1;
		}

		previous = entry;
	}

	return output;
}

const ascii = ({ text }: { text: string }): number[] =>
	Array.from(text, (character) => character.charCodeAt(0));

const findRun = ({
	bytes,
	run,
}: {
	bytes: Uint8Array;
	run: number[];
}): number[] =>
	Array.from(
		{ length: bytes.length - run.length + 1 },
		(_, index) => index,
	).filter((index) =>
		run.every((value, offset) => bytes[index + offset] === value),
	);

describe("quantize", () => {
	test("keeps exactly the colours of an image that has few enough", () => {
		const rgba = [
			255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 0, 0, 255,
		];

		const palette = quantize({ rgba });

		expect(palette).toHaveLength(3);
		expect(palette).toContainEqual([255, 0, 0]);
		expect(palette).toContainEqual([0, 255, 0]);
		expect(palette).toContainEqual([0, 0, 255]);
	});

	test("limits a busy image to maxColors", () => {
		const rgba: number[] = [];
		for (let index = 0; index < 500; index++) {
			rgba.push(index % 256, (index * 7) % 256, (index * 13) % 256, 255);
		}

		const palette = quantize({ rgba, maxColors: 16 });

		expect(palette.length).toBeLessThanOrEqual(16);
		expect(palette.length).toBeGreaterThan(0);
	});
});

describe("applyPalette", () => {
	test("maps every pixel to the index of its own colour", () => {
		const rgba = [
			255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 0, 0, 255,
		];
		const palette = quantize({ rgba });

		const indices = applyPalette({ rgba, palette });

		const red = palette.findIndex(
			([r, g, b]) => r === 255 && g === 0 && b === 0,
		);
		const green = palette.findIndex(
			([r, g, b]) => r === 0 && g === 255 && b === 0,
		);
		const blue = palette.findIndex(
			([r, g, b]) => r === 0 && g === 0 && b === 255,
		);

		expect(Array.from(indices)).toEqual([red, green, blue, red]);
	});

	test("picks the nearest colour for a colour that is not in the palette", () => {
		const palette = [
			[0, 0, 0],
			[255, 255, 255],
		];
		const rgba = [250, 250, 250, 255, 5, 5, 5, 255];

		expect(Array.from(applyPalette({ rgba, palette }))).toEqual([1, 0]);
	});
});

describe("lzwEncode", () => {
	test("round trips sixteen zeros at the smallest code size", () => {
		const indices = Array.from({ length: 16 }, () => 0);

		const decoded = decodeLzw({
			data: lzwEncode({ indices, minCodeSize: 2 }),
			minCodeSize: 2,
		});

		expect(decoded).toEqual(indices);
	});

	test("round trips every byte value with an eight bit code size", () => {
		const indices = Array.from({ length: 256 }, (_, index) => index);

		const decoded = decodeLzw({
			data: lzwEncode({ indices, minCodeSize: 8 }),
			minCodeSize: 8,
		});

		expect(decoded).toEqual(indices);
	});

	test("round trips a thousand pseudo-random indices", () => {
		let x = 1;
		const indices = Array.from({ length: 1000 }, () => {
			x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff;
			return x % 16;
		});

		const decoded = decodeLzw({
			data: lzwEncode({ indices, minCodeSize: 4 }),
			minCodeSize: 4,
		});

		expect(decoded).toEqual(indices);
	});
});

describe("createGifEncoder", () => {
	const palette = [
		[255, 0, 0],
		[0, 255, 0],
	];
	const indices = [0, 1, 0, 1, 0, 1];

	test("writes a GIF89a header and descriptor for a 3x2 image", () => {
		const encoder = createGifEncoder({ width: 3, height: 2 });
		encoder.addFrame({ indices, palette, delayCs: 8 });
		encoder.finish();

		const bytes = encoder.bytes();

		expect(Array.from(bytes.slice(0, 6))).toEqual(ascii({ text: "GIF89a" }));
		expect(Array.from(bytes.slice(6, 10))).toEqual([3, 0, 2, 0]);
		expect(bytes[bytes.length - 1]).toBe(0x3b);
	});

	test("writes the loop extension exactly once", () => {
		const encoder = createGifEncoder({ width: 3, height: 2 });
		encoder.addFrame({ indices, palette, delayCs: 8 });
		encoder.finish();

		const runs = findRun({
			bytes: encoder.bytes(),
			run: ascii({ text: "NETSCAPE2.0" }),
		});

		expect(runs).toHaveLength(1);
	});

	test("counts frames and puts each frame's delay in its control extension", () => {
		const encoder = createGifEncoder({ width: 3, height: 2 });
		encoder.addFrame({ indices, palette, delayCs: 8 });
		encoder.addFrame({ indices, palette, delayCs: 8 });
		encoder.finish();

		const bytes = encoder.bytes();
		const controlExtensions = findRun({
			bytes,
			run: [0x21, 0xf9, 0x04],
		});

		expect(encoder.frameCount).toBe(2);
		expect(controlExtensions).toHaveLength(2);
		for (const index of controlExtensions) {
			// 21 F9 04 <packed> <delay lo> <delay hi>
			expect(bytes[index + 4]).toBe(8);
			expect(bytes[index + 5]).toBe(0);
		}
	});
});
