import { createHash } from "node:crypto";
import { readFile, readdir, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const web = fileURLToPath(new URL("..", import.meta.url));
const generated = join(web, "../../rust/wasm/pkg/opencut_wasm_bg.wasm");
const require = createRequire(import.meta.url);
const installed = join(
	dirname(require.resolve("opencut-wasm")),
	"opencut_wasm_bg.wasm",
);
const hash = async (path) =>
	createHash("sha256")
		.update(await readFile(path))
		.digest("hex");
const expected = await hash(generated);
if ((await hash(installed)) !== expected) {
	throw new Error(
		"Installed renderer is stale. Rebuild WASM, then reinstall the local file dependency.",
	);
}
// Keep this byte-for-byte equivalent to rust/wasm/build.rs: sorted depth-first
// traversal, excluding any entry named pkg/target, then the four explicit files.
// Each file contributes u64-LE UTF-8 path length, path, u64-LE size, and contents.
const root = join(web, "../..");
const sourceHash = createHash("sha256");
function lengthBytes(length) {
	const bytes = Buffer.alloc(8);
	bytes.writeBigUInt64LE(BigInt(length));
	return bytes;
}
async function hashSourceFile(path) {
	const name = Buffer.from(relative(root, path));
	const contents = await readFile(path);
	sourceHash.update(lengthBytes(name.length));
	sourceHash.update(name);
	sourceHash.update(lengthBytes(contents.length));
	sourceHash.update(contents);
}
async function hashSourceTree(path) {
	const entries = await readdir(path);
	// Rust Path ordering uses UTF-8 bytes on Unix, not JS UTF-16 or locale order.
	entries.sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
	for (const entry of entries) {
		if (entry === "pkg" || entry === "target") continue;
		const child = join(path, entry);
		if ((await stat(child)).isDirectory()) await hashSourceTree(child);
		else await hashSourceFile(child);
	}
}
await hashSourceTree(join(root, "rust"));
for (const file of [
	"Cargo.toml",
	"Cargo.lock",
	"docs/engineering/contracts/colour-grade-v1.md",
	"docs/engineering/contracts/colour-grade-v1.golden.json",
]) {
	await hashSourceFile(join(root, file));
}
const currentSourceDigest = `sha256:${sourceHash.digest("hex")}`;

// Read the identity from the actual WASM export using its generated bindings.
// No GPU initialization is needed for getRendererBuildInfo.
const bindings = await import(
	pathToFileURL(join(dirname(generated), "opencut_wasm_bg.js")).href
);
const { instance } = await WebAssembly.instantiate(await readFile(generated), {
	"./opencut_wasm_bg.js": bindings,
});
bindings.__wbg_set_wasm(instance.exports);
instance.exports.__wbindgen_start?.();
const { sourceDigest } = JSON.parse(bindings.getRendererBuildInfo());
if (sourceDigest !== currentSourceDigest) {
	throw new Error(
		`Renderer source digest mismatch: embedded=${sourceDigest}, current=${currentSourceDigest}. Rebuild WASM, then reinstall the local file dependency.`,
	);
}
if (process.argv.includes("--bundle")) {
	async function* files(dir) {
		for (const entry of await readdir(dir, { withFileTypes: true })) {
			const path = join(dir, entry.name);
			if (entry.isDirectory()) yield* files(path);
			else if (entry.name.endsWith(".wasm")) yield path;
		}
	}
	let matched = false;
	for await (const path of files(join(web, "out"))) {
		if ((await hash(path)) === expected) matched = true;
	}
	if (!matched)
		throw new Error(
			"Static export does not contain the locally built renderer WASM.",
		);
}
console.log(
	`[renderer-provenance] sources=${currentSourceDigest}; ${process.argv.includes("--bundle") ? "generated = installed = bundled" : "generated = installed"}: sha256:${expected}`,
);
