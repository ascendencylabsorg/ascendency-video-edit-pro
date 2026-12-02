import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { precompress, wasmFiles } from "../precompress.mjs";

describe("precompress", () => {
	test("writes .br and .gz beside every .wasm at any depth, which decompress to the original bytes", () => {
		const dir = mkdtempSync(join(tmpdir(), "precompress-"));
		try {
			mkdirSync(join(dir, "_next/static/chunks"), { recursive: true });
			const engine = Buffer.from("\0asm".repeat(4096));
			writeFileSync(join(dir, "_next/static/chunks/engine.wasm"), engine);
			writeFileSync(join(dir, "index.html"), "<html></html>");

			const written = precompress(dir);

			expect(written.map((w) => w.path)).toEqual([join(dir, "_next/static/chunks/engine.wasm")]);
			const base = join(dir, "_next/static/chunks/engine.wasm");
			expect(brotliDecompressSync(readFileSync(`${base}.br`)).equals(engine)).toBe(true);
			expect(gunzipSync(readFileSync(`${base}.gz`)).equals(engine)).toBe(true);
			expect(written[0].br).toBeLessThan(engine.length);
			// The original stays for browsers that do not accept compression, and is never altered.
			expect(readFileSync(base).equals(engine)).toBe(true);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("ignores files that are not .wasm, including its own output", () => {
		const dir = mkdtempSync(join(tmpdir(), "precompress-"));
		try {
			writeFileSync(join(dir, "a.wasm"), "x");
			writeFileSync(join(dir, "a.wasm.br"), "x");
			writeFileSync(join(dir, "b.js"), "x");
			expect(wasmFiles(dir)).toEqual([join(dir, "a.wasm")]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
