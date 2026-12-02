// Writes pre-compressed copies (.br and .gz) beside every .wasm file in the static export (out/).
// Azure Static Web Apps compresses HTML and JavaScript itself but served the 3 MB renderer engine uncompressed
// (measured 2 Dec 2026: no content-encoding on application/wasm). The host serves a pre-compressed sibling to browsers
// that accept it; browsers that do not still get the original file, which is left untouched.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

/** Brotli at maximum quality, sized to the input so large files keep the full window. */
export function brotli(bytes) {
	return brotliCompressSync(bytes, {
		params: {
			[constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
			[constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_GENERIC,
			[constants.BROTLI_PARAM_SIZE_HINT]: bytes.length,
		},
	});
}

export function gzip(bytes) {
	return gzipSync(bytes, { level: 9 });
}

/** Every .wasm file under `dir`, at any depth. */
export function wasmFiles(dir) {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return wasmFiles(path);
		return entry.name.endsWith(".wasm") ? [path] : [];
	});
}

/** Writes `<file>.br` and `<file>.gz` for each .wasm file under `dir`; returns what was written. */
export function precompress(dir) {
	return wasmFiles(dir).map((path) => {
		const original = readFileSync(path);
		const br = brotli(original);
		const gz = gzip(original);
		writeFileSync(`${path}.br`, br);
		writeFileSync(`${path}.gz`, gz);
		return { path, original: original.length, br: br.length, gz: gz.length };
	});
}

function main() {
	const outDir = resolve(dirname(fileURLToPath(import.meta.url)), "../out");
	if (!statSync(outDir, { throwIfNoEntry: false })?.isDirectory()) {
		throw new Error(`no export found at ${outDir}; run next build first`);
	}
	const written = precompress(outDir);
	if (written.length === 0) throw new Error(`no .wasm files found in ${outDir}`);
	for (const { path, original, br, gz } of written) {
		const kb = (n) => `${Math.round(n / 1024)} KB`;
		console.log(`precompress: ${path.slice(outDir.length + 1)} ${kb(original)} -> br ${kb(br)}, gz ${kb(gz)}`);
	}
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
