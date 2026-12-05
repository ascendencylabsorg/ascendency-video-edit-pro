import { describe, expect, test } from "bun:test";
import { buildZip, crc32 } from "../zip";

const encoder = new TextEncoder();

const readUint16 = ({ bytes, offset }: { bytes: Uint8Array; offset: number }) =>
	new DataView(bytes.buffer, bytes.byteOffset).getUint16(offset, true);

const readUint32 = ({ bytes, offset }: { bytes: Uint8Array; offset: number }) =>
	new DataView(bytes.buffer, bytes.byteOffset).getUint32(offset, true);

const decode = ({ bytes }: { bytes: Uint8Array }) =>
	new TextDecoder().decode(bytes);

interface CentralEntry {
	name: string;
	offset: number;
	dataOffset: number;
	size: number;
}

/** Walks the central directory, so assertions read like an unzip tool. */
function centralDirectory({ bytes }: { bytes: Uint8Array }): {
	entries: CentralEntry[];
	offset: number;
	count: number;
} {
	const eocdOffset = bytes.length - 22;
	const count = readUint16({ bytes, offset: eocdOffset + 10 });
	const offset = readUint32({ bytes, offset: eocdOffset + 16 });

	const entries: CentralEntry[] = [];
	let cursor = offset;
	for (let index = 0; index < count; index += 1) {
		const nameLength = readUint16({ bytes, offset: cursor + 28 });
		const size = readUint32({ bytes, offset: cursor + 24 });
		const localOffset = readUint32({ bytes, offset: cursor + 42 });
		const localNameLength = readUint16({ bytes, offset: localOffset + 26 });
		entries.push({
			name: decode({
				bytes: bytes.subarray(cursor + 46, cursor + 46 + nameLength),
			}),
			offset: localOffset,
			dataOffset: localOffset + 30 + localNameLength,
			size,
		});
		cursor += 46 + nameLength;
	}

	return { entries, offset, count };
}

describe("crc32", () => {
	test("matches the known checksum of hello", () => {
		expect(crc32({ bytes: encoder.encode("hello") })).toBe(0x3610a686);
	});

	test("is zero for no bytes", () => {
		expect(crc32({ bytes: new Uint8Array(0) })).toBe(0);
	});
});

describe("buildZip", () => {
	const files = [
		{ name: "a.txt", bytes: encoder.encode("first") },
		{ name: "b.txt", bytes: encoder.encode("second") },
	];

	test("starts with a local file header and ends with an end of central directory", () => {
		const zip = buildZip({ files });

		expect(Array.from(zip.subarray(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);

		const eocd = zip.length - 22;
		expect(Array.from(zip.subarray(eocd, eocd + 4))).toEqual([
			0x50, 0x4b, 0x05, 0x06,
		]);
		expect(readUint16({ bytes: zip, offset: eocd + 10 })).toBe(2);

		const centralOffset = readUint32({ bytes: zip, offset: eocd + 16 });
		expect(readUint32({ bytes: zip, offset: centralOffset })).toBe(0x02014b50);
	});

	test("stores file data unchanged and lists both names", () => {
		const zip = buildZip({ files });
		const { entries } = centralDirectory({ bytes: zip });

		expect(entries.map((entry) => entry.name)).toEqual(["a.txt", "b.txt"]);
		expect(
			entries.map((entry) =>
				decode({
					bytes: zip.subarray(entry.dataOffset, entry.dataOffset + entry.size),
				}),
			),
		).toEqual(["first", "second"]);
	});

	test("renames a duplicate before its extension", () => {
		const zip = buildZip({
			files: [
				{ name: "a.txt", bytes: encoder.encode("one") },
				{ name: "a.txt", bytes: encoder.encode("two") },
			],
		});

		const { entries } = centralDirectory({ bytes: zip });
		expect(entries.map((entry) => entry.name)).toEqual(["a.txt", "a (2).txt"]);
	});

	test("rejects names that climb out of the archive", () => {
		expect(() =>
			buildZip({ files: [{ name: "../x", bytes: encoder.encode("x") }] }),
		).toThrow();
	});

	test("rejects absolute names", () => {
		expect(() =>
			buildZip({
				files: [{ name: "/etc/passwd", bytes: encoder.encode("x") }],
			}),
		).toThrow();
	});

	test("uses the given date for the DOS stamp", () => {
		const zip = buildZip({
			files: [{ name: "a.txt", bytes: encoder.encode("x") }],
			date: new Date(2024, 4, 6, 7, 8, 10),
		});

		expect(readUint16({ bytes: zip, offset: 10 })).toBe(
			(7 << 11) | (8 << 5) | 5,
		);
		expect(readUint16({ bytes: zip, offset: 12 })).toBe(
			(44 << 9) | (5 << 5) | 6,
		);
	});
});
