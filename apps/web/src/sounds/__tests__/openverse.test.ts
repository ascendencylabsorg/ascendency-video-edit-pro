import { describe, expect, test } from "bun:test";
import {
	buildSearchUrl,
	mapResult,
	searchSounds,
	type OpenverseAudioResult,
	type SoundSearchFetch,
} from "@/sounds/openverse";

const RAW_RESULT: OpenverseAudioResult = {
	id: "eab8a6e2",
	title: "Deep Whoosh #1",
	creator: "Kinoton",
	license: "cc0",
	license_url: "https://creativecommons.org/publicdomain/zero/1.0/",
	url: "https://cdn.example/x.mp3",
	duration: 3155,
	filetype: "mp3",
	attribution: "credit",
};

function fakeFetch({
	status,
	body,
}: {
	status: number;
	body?: unknown;
}): SoundSearchFetch {
	return async () =>
		new Response(body === undefined ? null : JSON.stringify(body), { status });
}

describe("buildSearchUrl", () => {
	test("asks only for commercial-use audio when the filter is on", () => {
		const commercial = new URL(
			buildSearchUrl({
				query: "door slam",
				page: 1,
				commercialOnly: true,
			}),
		);
		expect(commercial.searchParams.get("license_type")).toBe("commercial");
		expect(commercial.searchParams.get("q")).toBe("door slam");

		const anyLicense = new URL(
			buildSearchUrl({ query: "door slam", page: 1, commercialOnly: false }),
		);
		expect(anyLicense.searchParams.get("license_type")).toBeNull();
		expect(anyLicense.searchParams.get("q")).toBe("door slam");
	});
});

describe("mapResult", () => {
	test("maps an Openverse audio result to a sound effect", () => {
		const sound = mapResult({ raw: RAW_RESULT });

		expect(sound.id).toBe("eab8a6e2");
		expect(sound.name).toBe("Deep Whoosh #1");
		expect(sound.username).toBe("Kinoton");
		expect(sound.duration).toBe(3.155);
		expect(sound.previewUrl).toBe("https://cdn.example/x.mp3");
		expect(sound.downloadUrl).toBe("https://cdn.example/x.mp3");
		expect(sound.attribution).toBe("credit");
	});
});

describe("searchSounds", () => {
	test("reports more pages while the page is short of the page count", async () => {
		const page = await searchSounds({
			query: "whoosh",
			page: 1,
			fetchImpl: fakeFetch({
				status: 200,
				body: { result_count: 45, page_count: 3, results: [RAW_RESULT] },
			}),
		});

		expect(page.results).toHaveLength(1);
		expect(page.totalCount).toBe(45);
		expect(page.hasNextPage).toBe(true);
	});

	test("stops at the last page", async () => {
		const page = await searchSounds({
			query: "whoosh",
			page: 3,
			fetchImpl: fakeFetch({
				status: 200,
				body: { result_count: 45, page_count: 3, results: [RAW_RESULT] },
			}),
		});

		expect(page.hasNextPage).toBe(false);
	});

	test("rejects with the status when Openverse answers with an error", async () => {
		await expect(
			searchSounds({
				query: "whoosh",
				page: 1,
				fetchImpl: fakeFetch({ status: 500 }),
			}),
		).rejects.toThrow("500");
	});
});
