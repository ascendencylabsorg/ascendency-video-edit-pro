/** One file in a zip archive, stored as-is. */
export interface ZipFile {
	name: string;
	bytes: Uint8Array;
}

const LOCAL_FILE_HEADER_SIGNATURE = 0x04034b50;
const CENTRAL_DIRECTORY_SIGNATURE = 0x02014b50;
const END_OF_CENTRAL_DIRECTORY_SIGNATURE = 0x06054b50;

/** 2.0: the version every unzip tool understands. */
const ZIP_VERSION = 20;
/** Method 0: stored, no compression. */
const ZIP_METHOD_STORE = 0;
/** Bit 11: the name is UTF-8 rather than CP437. */
const ZIP_FLAG_UTF8 = 0x0800;

const LOCAL_FILE_HEADER_SIZE = 30;
const CENTRAL_DIRECTORY_ENTRY_SIZE = 46;
const END_OF_CENTRAL_DIRECTORY_SIZE = 22;

/** The smallest date the DOS stamp can express. */
const DEFAULT_ZIP_DATE = new Date(1980, 0, 1);

const MAX_ENTRIES = 0xffff;

const CRC32_POLYNOMIAL = 0xedb88320;

const textEncoder = new TextEncoder();

/** Standard CRC-32 table, built once from the reflected polynomial. */
const CRC32_TABLE = (() => {
	const table = new Uint32Array(256);
	for (let index = 0; index < 256; index += 1) {
		let value = index;
		for (let bit = 0; bit < 8; bit += 1) {
			value =
				(value & 1) === 1 ? CRC32_POLYNOMIAL ^ (value >>> 1) : value >>> 1;
		}
		table[index] = value >>> 0;
	}
	return table;
})();

/** CRC-32 of `bytes` as an unsigned 32-bit number. */
export function crc32({ bytes }: { bytes: Uint8Array }): number {
	let crc = 0xffffffff;
	for (const byte of bytes) {
		crc = CRC32_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
	}
	return (crc ^ 0xffffffff) >>> 0;
}

/** A name a zip can carry: relative, and never climbing out of the archive. */
function assertZipName({ name }: { name: string }): void {
	if (name.startsWith("/")) {
		throw new Error(`Zip entry name must be relative: ${name}`);
	}
	if (name.split(/[\\/]/).includes("..")) {
		throw new Error(`Zip entry name must not contain "..": ${name}`);
	}
}

/** A duplicate gets " (2)" before its extension, then " (3)" and so on. */
function uniqueZipName({
	name,
	taken,
}: {
	name: string;
	taken: Set<string>;
}): string {
	if (!taken.has(name)) return name;

	const dot = name.lastIndexOf(".");
	const stem = dot > 0 ? name.slice(0, dot) : name;
	const extension = dot > 0 ? name.slice(dot) : "";

	let counter = 2;
	let candidate = `${stem} (${counter})${extension}`;
	while (taken.has(candidate)) {
		counter += 1;
		candidate = `${stem} (${counter})${extension}`;
	}
	return candidate;
}

/** DOS time and date, in the local timezone the stamp was read from. */
function dosDateTime({ date }: { date: Date }): { time: number; date: number } {
	const year = Math.min(Math.max(date.getFullYear(), 1980), 2107);
	const month = date.getMonth() + 1;
	const day = date.getDate();
	const dateValue = ((year - 1980) << 9) | (month << 5) | day;
	const timeValue =
		(date.getHours() << 11) |
		(date.getMinutes() << 5) |
		(date.getSeconds() >> 1);
	return { time: timeValue, date: dateValue };
}

/**
 * A STORE (uncompressed) zip archive. Pure: the same files and date always
 * produce the same bytes, so the result is safe to compare in tests.
 */
export function buildZip({
	files,
	date,
}: {
	files: ZipFile[];
	date?: Date;
}): Uint8Array<ArrayBuffer> {
	if (files.length > MAX_ENTRIES) {
		throw new Error(`A zip cannot hold more than ${MAX_ENTRIES} files.`);
	}

	const stamp = dosDateTime({ date: date ?? DEFAULT_ZIP_DATE });
	const taken = new Set<string>();
	const entries = files.map((file) => {
		assertZipName({ name: file.name });
		const name = uniqueZipName({ name: file.name, taken });
		taken.add(name);
		return {
			nameBytes: textEncoder.encode(name),
			data: file.bytes,
			checksum: crc32({ bytes: file.bytes }),
		};
	});

	let localSize = 0;
	let centralSize = 0;
	for (const entry of entries) {
		localSize +=
			LOCAL_FILE_HEADER_SIZE + entry.nameBytes.length + entry.data.length;
		centralSize += CENTRAL_DIRECTORY_ENTRY_SIZE + entry.nameBytes.length;
	}

	const bytes = new Uint8Array(
		localSize + centralSize + END_OF_CENTRAL_DIRECTORY_SIZE,
	);
	const view = new DataView(bytes.buffer);
	const localOffsets: number[] = [];
	let offset = 0;

	for (const entry of entries) {
		localOffsets.push(offset);
		view.setUint32(offset, LOCAL_FILE_HEADER_SIGNATURE, true);
		view.setUint16(offset + 4, ZIP_VERSION, true);
		view.setUint16(offset + 6, ZIP_FLAG_UTF8, true);
		view.setUint16(offset + 8, ZIP_METHOD_STORE, true);
		view.setUint16(offset + 10, stamp.time, true);
		view.setUint16(offset + 12, stamp.date, true);
		view.setUint32(offset + 14, entry.checksum, true);
		view.setUint32(offset + 18, entry.data.length, true);
		view.setUint32(offset + 22, entry.data.length, true);
		view.setUint16(offset + 26, entry.nameBytes.length, true);
		view.setUint16(offset + 28, 0, true);
		offset += LOCAL_FILE_HEADER_SIZE;

		bytes.set(entry.nameBytes, offset);
		offset += entry.nameBytes.length;
		bytes.set(entry.data, offset);
		offset += entry.data.length;
	}

	const centralStart = offset;
	entries.forEach((entry, index) => {
		view.setUint32(offset, CENTRAL_DIRECTORY_SIGNATURE, true);
		view.setUint16(offset + 4, ZIP_VERSION, true);
		view.setUint16(offset + 6, ZIP_VERSION, true);
		view.setUint16(offset + 8, ZIP_FLAG_UTF8, true);
		view.setUint16(offset + 10, ZIP_METHOD_STORE, true);
		view.setUint16(offset + 12, stamp.time, true);
		view.setUint16(offset + 14, stamp.date, true);
		view.setUint32(offset + 16, entry.checksum, true);
		view.setUint32(offset + 20, entry.data.length, true);
		view.setUint32(offset + 24, entry.data.length, true);
		view.setUint16(offset + 28, entry.nameBytes.length, true);
		view.setUint16(offset + 30, 0, true);
		view.setUint16(offset + 32, 0, true);
		view.setUint16(offset + 34, 0, true);
		view.setUint16(offset + 36, 0, true);
		view.setUint32(offset + 38, 0, true);
		view.setUint32(offset + 42, localOffsets[index] ?? 0, true);
		offset += CENTRAL_DIRECTORY_ENTRY_SIZE;

		bytes.set(entry.nameBytes, offset);
		offset += entry.nameBytes.length;
	});

	view.setUint32(offset, END_OF_CENTRAL_DIRECTORY_SIGNATURE, true);
	view.setUint16(offset + 4, 0, true);
	view.setUint16(offset + 6, 0, true);
	view.setUint16(offset + 8, entries.length, true);
	view.setUint16(offset + 10, entries.length, true);
	view.setUint32(offset + 12, offset - centralStart, true);
	view.setUint32(offset + 16, centralStart, true);
	view.setUint16(offset + 20, 0, true);

	return bytes;
}
