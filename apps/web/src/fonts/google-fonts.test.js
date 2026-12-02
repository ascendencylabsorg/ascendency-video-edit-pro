import { expect, test } from "bun:test";
import { clearFontAtlasCache, loadFullFont } from "./google-fonts";

test("Montserrat loads real heavy faces, caches by weights, and coalesces concurrent requests", async () => {
	const original = globalThis.document;
	const urls = [];
	const faces = [];
	globalThis.document = {
		createElement: () => ({ addEventListener: (name, callback) => { if (name === "load") queueMicrotask(callback); } }),
		head: { appendChild: (link) => urls.push(link.href) },
		fonts: { load: async (font) => { faces.push(font); return [{}]; } },
	};
	clearFontAtlasCache();
	try {
		await loadFullFont({ family: "Montserrat", weights: [400] });
		await Promise.all([loadFullFont({ family: "Montserrat" }), loadFullFont({ family: "Montserrat" })]);
		expect(urls).toHaveLength(2);
		expect(urls[1]).toBe("https://fonts.googleapis.com/css2?family=Montserrat:wght@400;700;800;900&display=swap");
		expect(faces).toContain('800 16px "Montserrat"');
		expect(faces).toContain('900 16px "Montserrat"');
		await loadFullFont({ family: "Montserrat" });
		expect(urls).toHaveLength(2);
	} finally {
		globalThis.document = original;
		clearFontAtlasCache();
	}
});

test("a missing font face rejects and can be retried instead of caching fallback glyphs", async () => {
	const original = globalThis.document;
	let available = false;
	let requests = 0;
	globalThis.document = {
		createElement: () => ({ addEventListener: (name, callback) => { if (name === "load") queueMicrotask(callback); } }),
		head: { appendChild: () => { requests++; } },
		fonts: { load: async () => available ? [{}] : [] },
	};
	clearFontAtlasCache();
	try {
		await expect(loadFullFont({ family: "Montserrat" })).rejects.toThrow("Font face unavailable");
		available = true;
		await loadFullFont({ family: "Montserrat" });
		expect(requests).toBe(2);
	} finally {
		globalThis.document = original;
		clearFontAtlasCache();
	}
});
