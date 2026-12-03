import { expect, test } from "bun:test";
import { clearFontAtlasCache, isFontReady, loadFonts, loadFullFont } from "./google-fonts";

test("Archivo loads real heavy faces, caches by weights, and coalesces concurrent requests", async () => {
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
		await loadFullFont({ family: "Archivo", weights: [400] });
		expect(isFontReady({ family: "Archivo", weight: 400 })).toBe(true);
		expect(isFontReady({ family: "Archivo", weight: 900 })).toBe(false);
		await Promise.all([loadFullFont({ family: "Archivo" }), loadFullFont({ family: "Archivo" })]);
		expect(urls).toHaveLength(2);
		expect(urls[1]).toBe("https://fonts.googleapis.com/css2?family=Archivo:wght@400;700;800;900&display=swap");
		expect(faces).toContain('800 16px "Archivo"');
		expect(faces).toContain('900 16px "Archivo"');
		await loadFullFont({ family: "Archivo" });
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
		await expect(loadFullFont({ family: "Archivo" })).rejects.toThrow("Font face unavailable");
		available = true;
		await loadFullFont({ family: "Archivo" });
		expect(requests).toBe(2);
	} finally {
		globalThis.document = original;
		clearFontAtlasCache();
	}
});


test("italic faces are requested with the ital axis and loaded alongside the upright ones", async () => {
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
		await loadFonts({ families: [], italicFamilies: ["Instrument Serif"] });
		expect(urls.at(-1)).toContain("family=Instrument+Serif:ital,wght@0,");
		expect(urls.at(-1)).toContain(";1,");
		expect(faces.some((face) => face.startsWith("italic ") && face.includes("Instrument Serif"))).toBe(true);
		expect(faces.some((face) => !face.startsWith("italic ") && face.includes("Instrument Serif"))).toBe(true);
	} finally {
		globalThis.document = original;
		clearFontAtlasCache();
	}
});
