import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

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
	`[renderer-provenance] ${process.argv.includes("--bundle") ? "generated = installed = bundled" : "generated = installed"}: sha256:${expected}`,
);
