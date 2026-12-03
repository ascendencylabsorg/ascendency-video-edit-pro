import type { FontAtlas } from "@/fonts/types";
import { SYSTEM_FONTS } from "@/fonts/system-fonts";

const GOOGLE_FONTS_CSS = "https://fonts.googleapis.com/css2";
const FONT_ATLAS_PATH = "/fonts/font-atlas.json";
const FONT_CHUNK_PATH_PREFIX = "/fonts/font-chunk-";

const fullLoaded = new Set<string>();
const loadingFonts = new Map<string, Promise<void>>();

function webFontFamily({ family }: { family: string }): string {
	return family;
}

/** Synchronous geometry must never be measured against a temporary fallback face. */
export function isFontReady({ family, weight }: { family: string; weight: number }): boolean {
	if (SYSTEM_FONTS.has(family)) return true;
	const prefix = `${webFontFamily({ family })}:`;
	return [...fullLoaded].some((key) => key.startsWith(prefix) && key.slice(prefix.length).split(",").map(Number).includes(weight));
}

let cachedAtlas: FontAtlas | null = null;
let atlasFetchPromise: Promise<FontAtlas | null> | null = null;

function encodeGoogleFontsFamily(family: string): string {
	return family.replace(/ /g, "+");
}

export function getCachedFontAtlas(): FontAtlas | null {
	return cachedAtlas;
}

export function clearFontAtlasCache(): void {
	cachedAtlas = null;
	atlasFetchPromise = null;
	fullLoaded.clear();
	loadingFonts.clear();
}

export function loadFontAtlas(): Promise<FontAtlas | null> {
	if (cachedAtlas) return Promise.resolve(cachedAtlas);
	if (atlasFetchPromise) return atlasFetchPromise;

	atlasFetchPromise = fetch(FONT_ATLAS_PATH)
		.then(async (response) => {
			if (!response.ok) return null;
			const data: FontAtlas = await response.json();
			cachedAtlas = data;
			preloadChunkImages({ atlas: data });
			return data;
		})
		.catch(() => null);

	return atlasFetchPromise;
}

function preloadChunkImages({ atlas }: { atlas: FontAtlas }): void {
	const maxChunk = Math.max(
		...Object.values(atlas.fonts).map((entry) => entry.ch),
	);
	for (let i = 0; i <= maxChunk; i++) {
		// hint browser to preload chunk images without blocking
		const img = new Image();
		img.src = `${FONT_CHUNK_PATH_PREFIX}${i}.avif`;
	}
}

export async function loadFullFont({
	family: requestedFamily,
	weights,
}: {
	family: string;
	weights?: number[];
}): Promise<void> {
	// Archivo is the caption family (non-geometric; geometric sans are banned, 3 Dec 2026): load its heavy faces.
	const family = webFontFamily({ family: requestedFamily });
	const heavyCaptionFamily = family === "Archivo";
	const atlas = cachedAtlas ?? (heavyCaptionFamily || weights ? null : await loadFontAtlas());
	const supported = atlas?.fonts[family]?.s.filter((style) => /^\d+$/.test(style)).map(Number);
	const requestedWeights = weights ?? (heavyCaptionFamily ? [400, 700, 800, 900]
		: supported?.length ? supported : [400, 700]);
	const key = `${family}:${requestedWeights.join(",")}`;
	if (fullLoaded.has(key)) return;
	const pending = loadingFonts.get(key);
	if (pending) return pending;
	const loading = fetchFontStyles({ family, weights: requestedWeights }).then(() => { fullLoaded.add(key); });
	loadingFonts.set(key, loading);
	try { await loading; } finally { loadingFonts.delete(key); }
}

async function fetchFontStyles({ family, weights }: { family: string; weights: number[] }): Promise<void> {

	const url = `${GOOGLE_FONTS_CSS}?family=${encodeGoogleFontsFamily(family)}:wght@${weights.join(";")}&display=swap`;
	const link = document.createElement("link");
	link.rel = "stylesheet";
	link.href = url;
	document.head.appendChild(link);
	await new Promise<void>((resolve, reject) => {
		link.addEventListener("load", () => resolve(), { once: true });
		link.addEventListener("error", () => { link.remove(); reject(new Error(`Failed to load font: ${family}`)); }, { once: true });
	});
	await Promise.all(
		weights.map(async (weight) => {
			const faces = await document.fonts.load(`${weight} 16px "${family.replace(/"/g, '\\"')}"`);
			if (!faces.length) throw new Error(`Font face unavailable: ${family} ${weight}`);
		}),
	);
}

export async function loadFonts({
	families,
}: {
	families: string[];
}): Promise<void> {
	const googleFonts = families.filter((family) => !SYSTEM_FONTS.has(family));
	await Promise.all(googleFonts.map((family) => loadFullFont({ family })));
}
