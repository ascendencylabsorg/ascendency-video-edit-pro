// Fails the build if any page in the static export links to an internal path that does not exist in out/.
// Catches links to removed pages before they reach the live site.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HREF = /\bhref="(\/[^"#?]*)/g;

/** Internal link targets in the HTML (paths starting with a single "/"). */
export function internalLinks(html) {
	return [...html.matchAll(HREF)].map((m) => m[1]).filter((p) => !p.startsWith("//") && !p.startsWith("/_next/"));
}

/** True when a static export in outDir contains the given path. */
export function exists(outDir, path) {
	const clean = decodeURIComponent(path).replace(/\/+$/, "");
	return [join(outDir, clean), join(outDir, `${clean}.html`), join(outDir, clean, "index.html")].some((f) => clean === "" ? existsSync(join(outDir, "index.html")) : existsSync(f));
}

function htmlFiles(dir) {
	return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
		const p = join(dir, e.name);
		return e.isDirectory() ? htmlFiles(p) : e.name.endsWith(".html") ? [p] : [];
	});
}

function main() {
	const outDir = resolve(dirname(fileURLToPath(import.meta.url)), "../out");
	const broken = new Map();
	for (const page of htmlFiles(outDir)) {
		for (const link of internalLinks(readFileSync(page, "utf8"))) {
			if (!exists(outDir, link)) broken.set(link, page.replace(`${outDir}/`, ""));
		}
	}
	if (broken.size > 0) {
		for (const [link, page] of broken) console.error(`broken internal link ${link} (first seen in ${page})`);
		process.exit(1);
	}
	console.log("internal links: all resolve");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
