/**
 * Bun test preload: load wasm-bindgen "bundler" packages the way browsers and bundlers do.
 *
 * `opencut-wasm` imports its `.wasm` file as an ES module and expects the instance's exports (including
 * `__wbindgen_start`). Bun's built-in `.wasm` import does not instantiate with the JS glue as the import object, so
 * importing anything that touches media time failed under `bun test` (issue #9). This plugin instantiates the module
 * with its own glue file as the import namespace and returns the real exports.
 */
import { plugin } from "bun";
import { dirname, join } from "node:path";

plugin({
	name: "wasm-bindgen-bundler",
	setup(build) {
		build.onLoad({ filter: /_bg\.wasm$/ }, async ({ path }) => {
			const bytes = await Bun.file(path).arrayBuffer();
			const glueName = path.split("/").at(-1)?.replace(/\.wasm$/, ".js") ?? "";
			const glue = await import(join(dirname(path), glueName));
			const { instance } = await WebAssembly.instantiate(bytes, { [`./${glueName}`]: glue });
			return { exports: instance.exports, loader: "object" };
		});
	},
});
