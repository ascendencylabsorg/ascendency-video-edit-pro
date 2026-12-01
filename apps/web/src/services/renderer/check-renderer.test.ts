import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
	copyFile,
	mkdir,
	mkdtemp,
	rename,
	rm,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

// Known answer for build.rs's UTF-8 paths, u64 little-endian lengths and bytes.
const sourceDigest =
	"sha256:e70ec85dc0c3fbf02e547bac940110fda6774c00a339f6b02fef817748a39132";
const sources = {
	"rust/wasm/build.rs": "fixture build\n",
	"rust/wasm/src/lib.rs": "fixture renderer\n",
	"rust/crates/z.txt": Buffer.from([0x7a, 0, 0xff]),
	"rust/crates/\ue000.txt": "bmp\n",
	"rust/crates/\u{10000}.txt": "astral\n",
	"Cargo.toml": "[workspace]\n",
	"Cargo.lock": "# fixture lock\n",
	"docs/engineering/contracts/colour-grade-v1.md": "contract\n",
	"docs/engineering/contracts/colour-grade-v1.golden.json": "{}\n",
};

function leb(value: number): number[] {
	const bytes: number[] = [];
	do {
		const byte = value & 0x7f;
		value >>>= 7;
		bytes.push(byte | (value ? 0x80 : 0));
	} while (value);
	return bytes;
}

function section({ id, bytes }: { id: number; bytes: number[] }): number[] {
	return [id, ...leb(bytes.length), ...bytes];
}

function name(value: string): number[] {
	const bytes = Buffer.from(value);
	return [...leb(bytes.length), ...bytes];
}

// A real WASM module with the build-info JSON in linear memory. Its JS glue
// reads that memory, so this exercises binary provenance rather than a JS tag.
function fixtureWasm(digest: string): Uint8Array {
	const json = Buffer.from(JSON.stringify({ sourceDigest: digest }));
	return Uint8Array.from([
		0,
		97,
		115,
		109,
		1,
		0,
		0,
		0,
		...section({ id: 5, bytes: [1, 0, 1] }),
		...section({ id: 7, bytes: [1, ...name("memory"), 2, 0] }),
		...section({
			id: 11,
			bytes: [1, 0, 0x41, 0, 0x0b, ...leb(json.length), ...json],
		}),
	]);
}

describe("renderer source provenance", () => {
	let root: string;
	let web: string;

	async function put({
		path,
		contents,
	}: {
		path: string;
		contents: string | Uint8Array;
	}) {
		const destination = join(root, path);
		await mkdir(dirname(destination), { recursive: true });
		await writeFile(destination, contents);
	}

	async function check(bundle = false) {
		const result = Bun.spawnSync({
			cmd: [
				"node",
				"scripts/check-renderer.mjs",
				...(bundle ? ["--bundle"] : []),
			],
			cwd: web,
			stdout: "pipe",
			stderr: "pipe",
		});
		return {
			exitCode: result.exitCode,
			output: result.stdout.toString() + result.stderr.toString(),
		};
	}

	beforeEach(async () => {
		root = await mkdtemp(join(tmpdir(), "renderer-provenance-"));
		web = join(root, "apps/web");
		for (const [path, contents] of Object.entries(sources)) {
			await put({ path, contents });
		}
		await mkdir(join(web, "scripts"), { recursive: true });
		await copyFile(
			new URL("../../../scripts/check-renderer.mjs", import.meta.url),
			join(web, "scripts/check-renderer.mjs"),
		);
		for (const path of [
			"rust/wasm/pkg",
			"apps/web/node_modules/opencut-wasm",
		]) {
			await put({
				path: `${path}/package.json`,
				contents: JSON.stringify({ type: "module", main: "opencut_wasm.js" }),
			});
			await put({ path: `${path}/opencut_wasm.js`, contents: "" });
			await put({
				path: `${path}/opencut_wasm_bg.js`,
				contents: `
let wasm;
export function __wbg_set_wasm(value) { wasm = value; }
export function getRendererBuildInfo() {
  const bytes = new Uint8Array(wasm.memory.buffer);
  return new TextDecoder().decode(bytes.subarray(0, bytes.indexOf(0)));
}`,
			});
			await put({
				path: `${path}/opencut_wasm_bg.wasm`,
				contents: fixtureWasm(sourceDigest),
			});
		}
		await put({
			path: "apps/web/out/assets/renderer.wasm",
			contents: fixtureWasm(sourceDigest),
		});
	});

	afterEach(async () => {
		await rm(root, { recursive: true, force: true });
	});

	test("accepts matching sources, generated, installed and bundled WASM", async () => {
		expect(await check(true)).toMatchObject({ exitCode: 0 });
	});

	test.each([
		"rust/wasm/src/lib.rs",
		"rust/wasm/build.rs",
		"Cargo.toml",
		"Cargo.lock",
		"docs/engineering/contracts/colour-grade-v1.md",
		"docs/engineering/contracts/colour-grade-v1.golden.json",
	])("rejects unchanged matching binaries after editing %s", async (path) => {
		await put({ path, contents: "changed after the WASM build\n" });
		const result = await check();
		expect(result.exitCode).not.toBe(0);
		expect(result.output).toContain("Renderer source digest mismatch");
	});

	test("rejects added, removed and renamed Rust files", async () => {
		await put({ path: "rust/new.rs", contents: "new source" });
		expect((await check()).exitCode).not.toBe(0);
		await rm(join(root, "rust/new.rs"));
		await rm(join(root, "rust/crates/z.txt"));
		expect((await check()).exitCode).not.toBe(0);
		await put({
			path: "rust/crates/z.txt",
			contents: sources["rust/crates/z.txt"],
		});
		await rename(
			join(root, "rust/crates/z.txt"),
			join(root, "rust/crates/a.txt"),
		);
		expect((await check()).exitCode).not.toBe(0);
	});

	test("excludes pkg and target at every depth, as build.rs does", async () => {
		await put({ path: "rust/crates/pkg/ignored.rs", contents: "ignored" });
		await put({ path: "rust/target/ignored.rs", contents: "ignored" });
		await put({ path: "rust/crates/target", contents: "ignored file" });
		expect((await check()).exitCode).toBe(0);
	});
});
