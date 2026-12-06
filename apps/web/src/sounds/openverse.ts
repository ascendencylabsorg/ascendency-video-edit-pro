import type { SoundEffect } from "@/sounds/types";

const OPENVERSE_AUDIO_URL = "https://api.openverse.org/v1/audio/";
const PAGE_SIZE = 20;

export interface OpenverseAudioResult {
	id: string;
	title: string;
	creator: string;
	license: string;
	license_url: string;
	url: string;
	/** Milliseconds, as Openverse returns it. */
	duration: number;
	filetype: string;
	attribution: string;
}

interface OpenverseSearchResponse {
	result_count: number;
	page_count: number;
	results: OpenverseAudioResult[];
}

type SearchResponse = Pick<Response, "ok" | "status" | "json">;

export type SoundSearchFetch = (input: string) => Promise<SearchResponse>;

export interface SoundSearchPage {
	results: SoundEffect[];
	totalCount: number;
	hasNextPage: boolean;
}

export function buildSearchUrl({
	query,
	page = 1,
	commercialOnly = false,
}: {
	query: string;
	page?: number;
	commercialOnly?: boolean;
}): string {
	const url = new URL(OPENVERSE_AUDIO_URL);
	url.searchParams.set("q", query);
	url.searchParams.set("page", String(page));
	url.searchParams.set("page_size", String(PAGE_SIZE));
	if (commercialOnly) {
		url.searchParams.set("license_type", "commercial");
	}
	return url.toString();
}

export function mapResult({ raw }: { raw: OpenverseAudioResult }): SoundEffect {
	return {
		id: raw.id,
		name: raw.title,
		description: "",
		url: raw.url,
		previewUrl: raw.url,
		downloadUrl: raw.url,
		duration: raw.duration / 1000,
		filesize: 0,
		type: raw.filetype,
		channels: 0,
		bitrate: 0,
		bitdepth: 0,
		samplerate: 0,
		username: raw.creator,
		tags: [],
		license: raw.license,
		attribution: raw.attribution,
		licenseUrl: raw.license_url,
		created: "",
		downloads: 0,
		rating: 0,
		ratingCount: 0,
	};
}

export async function searchSounds({
	query,
	page = 1,
	commercialOnly = true,
	fetchImpl = fetch,
}: {
	query: string;
	page?: number;
	commercialOnly?: boolean;
	fetchImpl?: SoundSearchFetch;
}): Promise<SoundSearchPage> {
	const response = await fetchImpl(
		buildSearchUrl({ query, page, commercialOnly }),
	);
	if (!response.ok) {
		throw new Error(
			`Openverse audio search failed with status ${response.status}`,
		);
	}

	const data: OpenverseSearchResponse = await response.json();
	return {
		results: data.results.map((raw) => mapResult({ raw })),
		totalCount: data.result_count,
		hasNextPage: page < data.page_count,
	};
}
