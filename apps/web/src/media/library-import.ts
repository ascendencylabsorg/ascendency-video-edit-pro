import { findLibraryItem } from "./library";
import { processMediaAssets, type ProcessedMediaAsset } from "./processing";

type LibraryFetch = (input: string, init?: RequestInit) => Promise<Response>;

/** Fetch only manifest-owned site paths; verify bytes before the normal editor import pipeline sees them. */
export async function fetchLibraryFile({
	id, fetcher = fetch,
}: { id: string; fetcher?: LibraryFetch }): Promise<File> {
	const item = findLibraryItem({ id });
	if (!item) throw new Error(`Unknown library item "${id}"`);
	const response = await fetcher(item.file, { credentials: "same-origin", redirect: "error" });
	if (!response.ok) throw new Error(`Could not fetch library item "${id}" (${response.status})`);
	const bytes = await response.arrayBuffer();
	const digest = await crypto.subtle.digest("SHA-256", bytes);
	const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
	if (hash !== item.sha256) throw new Error(`Library item "${id}" differs from its manifest; reload the editor`);
	return new File([bytes], item.file.split("/").at(-1)!, { type: "audio/mpeg", lastModified: 0 });
}

/** Preparation makes no project writes. The gateway commits the resulting asset with the accepted timeline. */
export async function prepareLibraryAsset({
	id,
	fetcher = fetch,
	processFiles = processMediaAssets,
}: {
	id: string;
	fetcher?: LibraryFetch;
	processFiles?: typeof processMediaAssets;
}): Promise<ProcessedMediaAsset> {
	const file = await fetchLibraryFile({ id, fetcher });
	const [asset] = await processFiles({ files: [file] });
	if (!asset || asset.type !== "audio" || !Number.isFinite(asset.duration) || (asset.duration ?? 0) <= 0) {
		if (asset?.url) URL.revokeObjectURL(asset.url);
		throw new Error(`Could not import library item "${id}" as playable audio`);
	}
	return asset;
}
