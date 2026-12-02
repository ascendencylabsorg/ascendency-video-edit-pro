// Writes out/staticwebapp.config.json after `next build` (static export): the security headers for the deployed site.
// Inline <script> blocks emitted by Next.js are allowed only by their exact SHA-256 hash, so no other inline script can
// run. See docs/adr/0004-static-local-first-deployment.md.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Third-party origins the editor legitimately contacts. Anything not listed here is blocked by the browser. */
export const ORIGINS = {
	fonts: ["https://fonts.googleapis.com", "https://fonts.gstatic.com"],
	logos: ["https://cdn.brandfetch.io"],
	// Speech-recognition model weights (data only, never code) for in-browser captions.
	models: ["https://huggingface.co", "https://*.huggingface.co", "https://*.hf.co"],
	// The optional local companion that lets Claude Code or Codex direct the editor (loopback only, fixed port).
	companion: ["ws://127.0.0.1:47827"],
};

const INLINE_SCRIPT = /<script(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi;

/** Base64 SHA-256 hashes of every inline script in the given HTML documents (deduplicated, sorted). */
export function inlineScriptHashes(htmlDocuments) {
	const hashes = new Set();
	for (const html of htmlDocuments) {
		for (const match of html.matchAll(INLINE_SCRIPT)) {
			const body = match[1];
			if (body.trim() === "") continue;
			hashes.add(`'sha256-${createHash("sha256").update(body, "utf8").digest("base64")}'`);
		}
	}
	return [...hashes].sort();
}

export function contentSecurityPolicy(scriptHashes) {
	const directives = {
		"default-src": ["'none'"],
		"script-src": ["'self'", "'wasm-unsafe-eval'", ...scriptHashes],
		"worker-src": ["'self'", "blob:"],
		// React and the editor set inline style attributes; styles cannot execute code.
		"style-src": ["'self'", "'unsafe-inline'", ORIGINS.fonts[0]],
		"font-src": ["'self'", "data:", ORIGINS.fonts[1]],
		"img-src": ["'self'", "data:", "blob:", ...ORIGINS.logos],
		"media-src": ["'self'", "data:", "blob:"],
		"connect-src": ["'self'", "data:", "blob:", ...ORIGINS.fonts, ...ORIGINS.models, ...ORIGINS.companion],
		"manifest-src": ["'self'"],
		"frame-src": ["'none'"],
		"object-src": ["'none'"],
		"base-uri": ["'self'"],
		"form-action": ["'self'"],
		"frame-ancestors": ["'none'"],
	};
	return `${Object.entries(directives)
		.map(([name, values]) => `${name} ${values.join(" ")}`)
		.join("; ")}; upgrade-insecure-requests`;
}

export function staticWebAppConfig(scriptHashes) {
	return {
		globalHeaders: {
			"Content-Security-Policy": contentSecurityPolicy(scriptHashes),
			"Strict-Transport-Security": "max-age=63072000; includeSubDomains",
			"X-Content-Type-Options": "nosniff",
			"X-Frame-Options": "DENY",
			"Referrer-Policy": "strict-origin-when-cross-origin",
			"Permissions-Policy":
				"camera=(), microphone=(), geolocation=(), display-capture=(), payment=(), usb=(), serial=(), bluetooth=(), hid=()",
			"Cross-Origin-Opener-Policy": "same-origin",
			"Cross-Origin-Resource-Policy": "same-origin",
			"X-Permitted-Cross-Domain-Policies": "none",
		},
		routes: [
			{ route: "/_next/static/*", headers: { "Cache-Control": "public, max-age=31536000, immutable" } },
			{ route: "/ort/*", headers: { "Cache-Control": "public, max-age=604800" } },
		],
		mimeTypes: { ".wasm": "application/wasm", ".mjs": "text/javascript" },
		responseOverrides: { 404: { rewrite: "/404.html" } },
	};
}

function htmlFiles(dir) {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return htmlFiles(path);
		return entry.name.endsWith(".html") ? [path] : [];
	});
}

function main() {
	const outDir = resolve(dirname(fileURLToPath(import.meta.url)), "../out");
	const pages = htmlFiles(outDir);
	if (pages.length === 0) throw new Error(`no HTML found in ${outDir}; run next build first`);
	const hashes = inlineScriptHashes(pages.map((p) => readFileSync(p, "utf8")));
	const config = staticWebAppConfig(hashes);
	writeFileSync(join(outDir, "staticwebapp.config.json"), `${JSON.stringify(config, null, "\t")}\n`);
	console.log(`staticwebapp.config.json: ${pages.length} pages, ${hashes.length} inline-script hashes`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
