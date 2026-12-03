import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { MEDIA_LIBRARY, listLibrary } from "../library";
import { fetchLibraryFile, prepareLibraryAsset } from "../library-import";

const publicRoot = join(import.meta.dir, "../../../public");

describe("bundled sound library", () => {
	test("every manifest entry has matching pinned media and an intact generation sidecar", async () => {
		expect(MEDIA_LIBRARY.length).toBe(17);
		expect(new Set(MEDIA_LIBRARY.map((item) => item.id)).size).toBe(MEDIA_LIBRARY.length);
		for (const item of MEDIA_LIBRARY) {
			const bytes = await readFile(join(publicRoot, item.file));
			const digest = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
			expect(digest).toBe(item.sha256);
			const sidecar = JSON.parse(await readFile(join(publicRoot, item.file.replace(/\.mp3$/, ".json")), "utf8"));
			expect(sidecar.engine).toBe("elevenlabs/sound-generation");
			expect(item.duration).toBeGreaterThan(0);
			expect(item.licence).toStartWith("Unknown");
			expect(item.kind).toBe("sfx");
		}
	});

	test("tool callers receive detached manifest records", () => {
		const listed = listLibrary();
		listed[0].id = "changed";
		expect(MEDIA_LIBRARY[0].id).toBe("air-swell");
	});

	test("fetches only manifest paths and prepares verified bytes through media processing", async () => {
		const item = MEDIA_LIBRARY.find((candidate) => candidate.id === "pop-text")!;
		const bytes = await readFile(join(publicRoot, item.file));
		const fetched: string[] = [];
		const fetcher = async (path: string) => {
			fetched.push(String(path));
			return new Response(bytes);
		};
		let processed = false;
		const result = await prepareLibraryAsset({
			id: item.id, fetcher,
			processFiles: async ({ files }) => {
				const file = Array.from(files)[0];
				processed = true;
				expect(file.name).toBe("pop-text.mp3");
				expect(file.type).toBe("audio/mpeg");
				expect(file.lastModified).toBe(0);
				expect(new Uint8Array(await file.arrayBuffer())).toEqual(new Uint8Array(bytes));
				return [{ name: file.name, type: "audio", duration: item.duration, file }];
			},
		});
		expect(processed).toBe(true);
		expect(fetched).toEqual(["/library/sfx/pop-text.mp3"]);
		expect(result.duration).toBe(item.duration);
	});

	test("rejects unlisted IDs, failed fetches and changed bytes before import", async () => {
		let called = false;
		const fetcher = async () => {
			called = true;
			return new Response("untrusted bytes");
		};
		await expect(fetchLibraryFile({ id: "../private", fetcher })).rejects.toThrow("Unknown library");
		expect(called).toBe(false);
		await expect(fetchLibraryFile({ id: "pop-text", fetcher })).rejects.toThrow("differs from its manifest");
		await expect(fetchLibraryFile({ id: "pop-text", fetcher: async () => new Response(null, { status: 404 }) })).rejects.toThrow("(404)");
	});
});
