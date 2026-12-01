// Copies the ONNX Runtime Web files used by in-browser transcription into public/ort/, so they are served from
// this site instead of a public CDN (transformers.js defaults to jsDelivr). This keeps the Content-Security-Policy
// free of third-party script hosts. See docs/adr/0004 and scripts/swa-config.mjs.
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ORT_FILES = [
	"ort-wasm-simd-threaded.mjs",
	"ort-wasm-simd-threaded.wasm",
	"ort-wasm-simd-threaded.jsep.mjs",
	"ort-wasm-simd-threaded.jsep.wasm",
];

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Finds the installed onnxruntime-web package (hoisted or nested under @huggingface/transformers). */
export function findOrtDist(base = appDir) {
	const candidates = [
		join(base, "node_modules/onnxruntime-web"),
		join(base, "../../node_modules/onnxruntime-web"),
		join(base, "node_modules/@huggingface/transformers/node_modules/onnxruntime-web"),
		join(base, "../../node_modules/@huggingface/transformers/node_modules/onnxruntime-web"),
	];
	const pkgDir = candidates.find((dir) => existsSync(join(dir, "package.json")));
	if (!pkgDir) throw new Error("onnxruntime-web is not installed; run bun install first");
	const { version } = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
	return { dist: join(pkgDir, "dist"), version };
}

function main() {
	const { dist, version } = findOrtDist();
	const outDir = join(appDir, "public/ort");
	mkdirSync(outDir, { recursive: true });
	for (const file of ORT_FILES) {
		const from = join(dist, file);
		if (!existsSync(from)) throw new Error(`missing ${file} in onnxruntime-web ${version}`);
		copyFileSync(from, join(outDir, file));
		console.log(`ort: ${file} (${(statSync(from).size / 1e6).toFixed(1)} MB) from onnxruntime-web ${version}`);
	}
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
