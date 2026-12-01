import { afterEach, expect, spyOn, test } from "bun:test";
import * as wasm from "opencut-wasm";
import { wasmCompositor } from "./compositor/wasm-compositor";
import type { ExternalTextureDescriptor } from "./compositor/types";
import { buildFrameDescriptor } from "./compositor/frame-descriptor";
import { resolveRenderTree } from "./resolve";
import { VideoNode } from "./nodes/video-node";
import { BlurBackgroundNode } from "./nodes/blur-background-node";
import { RootNode } from "./nodes/root-node";
import type { CanvasRenderer } from "./canvas-renderer";
import { videoCache } from "../video-cache/service";

const originalCanvas = globalThis.OffscreenCanvas;
class DecodeCanvas {
	width = 2;
	height = 2;
	pixel = 10;

	get canvas(): OffscreenCanvas {
		// This fixture only crosses the mocked decoder/upload boundary.
		// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
		return this as unknown as OffscreenCanvas;
	}
}

afterEach(() => {
	wasmCompositor.syncTextures([]);
	globalThis.OffscreenCanvas = originalCanvas;
});

test("a reused decoded canvas uploads changed pixels after a seek", () => {
	// T9 reproduction: the decoder repaints a pooled canvas without changing
	// its identity or dimensions. Capture the pixels at the GPU upload boundary.
	// Substitute only the constructor identity checked by the upload adapter.
	globalThis.OffscreenCanvas =
		// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
		DecodeCanvas as unknown as typeof OffscreenCanvas;
	const uploads: number[] = [];
	const upload = spyOn(wasm, "uploadTexture").mockImplementation(
		({ source }) => {
			if (!(source instanceof DecodeCanvas)) {
				throw new Error("Expected the pooled decode canvas");
			}
			uploads.push(source.pixel);
		},
	);
	const release = spyOn(wasm, "releaseTexture").mockImplementation(() => {});
	try {
		const source = new DecodeCanvas();
		const texture: ExternalTextureDescriptor & { contentVersion: number } = {
			kind: "external",
			id: "root:0:source",
			source: source.canvas,
			width: 2,
			height: 2,
			contentVersion: 1,
		};
		wasmCompositor.syncTextures([texture]);
		wasmCompositor.syncTextures([texture]);
		expect(uploads).toEqual([10]);
		source.pixel = 90;
		texture.contentVersion = 2;
		wasmCompositor.syncTextures([texture]);
		expect(uploads).toEqual([10, 90]);
		wasmCompositor.syncTextures([texture]);
		expect(uploads).toEqual([10, 90]);
	} finally {
		wasmCompositor.syncTextures([]);
		upload.mockRestore();
		release.mockRestore();
	}
});

test("decoded content versions reach video textures and blur backdrop hashes", async () => {
	const source = new DecodeCanvas();
	let contentVersion = 1;
	const decoded = spyOn(videoCache, "getFrameAt").mockImplementation(
		async () => ({
			canvas: source.canvas,
			timestamp: 0,
			duration: 1,
			contentVersion,
		}),
	);
	try {
		const params = {
			mediaId: "video",
			file: new File([], "video.mp4"),
			url: "blob:video",
			duration: 10,
			timeOffset: 0,
			trimStart: 0,
			trimEnd: 0,
		};
		const root = new RootNode({ duration: 10 })
			.add(
				new VideoNode({
					...params,
					transform: {
						scaleX: 1,
						scaleY: 1,
						position: { x: 0, y: 0 },
						rotate: 0,
					},
					opacity: 1,
				}),
			)
			.add(
				new BlurBackgroundNode({
					...params,
					mediaType: "video",
					blurIntensity: 10,
				}),
			);
		// Resolution and descriptor building only read these dimensions.
		// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
		const renderer = { width: 2, height: 2 } as CanvasRenderer;
		async function textures() {
			await resolveRenderTree({ node: root, renderer, time: 0 });
			return (await buildFrameDescriptor({ node: root, renderer })).textures;
		}
		const first = await textures();
		const cached = await textures();
		expect(first[0]).toMatchObject({ kind: "external", contentVersion: 1 });
		expect(cached).toMatchObject([
			{ contentVersion: 1 },
			{ contentHash: first[1].kind === "rendered" ? first[1].contentHash : "" },
		]);
		contentVersion = 2;
		source.pixel = 90;
		const next = await textures();
		expect(next[0]).toMatchObject({ source, contentVersion: 2 });
		expect(next[1].kind).toBe("rendered");
		if (next[1].kind !== "rendered" || first[1].kind !== "rendered") {
			throw new Error("Expected a derived blur texture");
		}
		expect(next[1].contentHash).not.toBe(first[1].contentHash);
	} finally {
		decoded.mockRestore();
	}
});
