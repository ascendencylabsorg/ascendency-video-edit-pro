import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { Canvas } from "@napi-rs/canvas";
import * as segmentation from "@/services/segmentation/person-segmentation";
import { registerDefaultEffects } from "@/effects";
import { clearBackgroundMaskCache, renderBackgroundStage } from "./background-stage";
import { videoCache } from "../video-cache/service";
import { resolveRenderTree } from "./resolve";
import { buildFrameDescriptor } from "./compositor/frame-descriptor";
import { VideoNode } from "./nodes/video-node";
import { RootNode } from "./nodes/root-node";
import type { CanvasRenderer } from "./canvas-renderer";
import { compositeBackground } from "./background-composite";
import { DEFAULT_BACKGROUND_PARAMETERS } from "@/effects/definitions/background";

const originalCanvas = globalThis.OffscreenCanvas;
const backgroundMask = { data: new Float32Array([0]), width: 1, height: 1 };
let infer: ReturnType<typeof spyOn<typeof segmentation, "segmentPerson">>;

beforeEach(() => {
	// Native Canvas implements the 2D operations under test, without a browser.
	// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
	globalThis.OffscreenCanvas = Canvas as unknown as typeof OffscreenCanvas;
	clearBackgroundMaskCache();
	infer = spyOn(segmentation, "segmentPerson").mockResolvedValue(backgroundMask);
});

afterEach(() => {
	infer.mockRestore();
	clearBackgroundMaskCache();
	globalThis.OffscreenCanvas = originalCanvas;
});

function sourceCanvas({ width = 2, height = 2, red = 200 } = {}): OffscreenCanvas {
	const source = new OffscreenCanvas(width, height);
	const context = source.getContext("2d");
	if (!context) throw new Error("Test needs a 2D canvas");
	context.fillStyle = `rgb(${red},0,0)`;
	context.fillRect(0, 0, width, height);
	return source;
}

function redPixel(source: OffscreenCanvas): number {
	const context = source.getContext("2d");
	if (!context) throw new Error("Test needs a 2D canvas");
	return context.getImageData(0, 0, 1, 1).data[0];
}

test("mask cache keys file identity, exact decoded time and dimensions, not effect settings", async () => {
	const file = new File([], "clip.mp4");
	const source = sourceCanvas();
	const render = (params: { dim: number }) => renderBackgroundStage({
		source, file, frameTime: 0.125, params,
	});
	expect(redPixel(await render({ dim: 0.5 }))).toBe(100);
	expect(redPixel(await render({ dim: 0.25 }))).toBe(150);
	expect(infer).toHaveBeenCalledTimes(1);
	await renderBackgroundStage({ source, file, frameTime: 0.126, params: { dim: 0.5 } });
	await renderBackgroundStage({
		source, file: new File([], "clip.mp4"), frameTime: 0.125, params: { dim: 0.5 },
	});
	await renderBackgroundStage({
		source: sourceCanvas({ width: 3 }), file, frameTime: 0.125, params: { dim: 0.5 },
	});
	expect(infer).toHaveBeenCalledTimes(4);
});

test("mask cache remains bounded to sixteen frames per file", async () => {
	const file = new File([], "clip.mp4");
	const source = sourceCanvas();
	for (let frameTime = 0; frameTime < 17; frameTime++) {
		await renderBackgroundStage({ source, file, frameTime, params: { dim: 0.5 } });
	}
	await renderBackgroundStage({ source, file, frameTime: 16, params: { dim: 0.5 } });
	expect(infer).toHaveBeenCalledTimes(17);
	await renderBackgroundStage({ source, file, frameTime: 0, params: { dim: 0.5 } });
	expect(infer).toHaveBeenCalledTimes(18);
});

test("concurrent requests share inference while each snapshots its own source", async () => {
	const pending = Promise.withResolvers<segmentation.PersonMask>();
	infer.mockImplementation(() => pending.promise);
	const file = new File([], "clip.mp4");
	const source = sourceCanvas();
	const first = renderBackgroundStage({ source, file, frameTime: 0, params: { dim: 0.5 } });
	const second = renderBackgroundStage({ source, file, frameTime: 0, params: { dim: 0.25 } });
	const context = source.getContext("2d");
	if (!context) throw new Error("Test needs a 2D canvas");
	context.fillStyle = "#0000ff";
	context.fillRect(0, 0, 2, 2);
	pending.resolve(backgroundMask);
	expect(redPixel(await first)).toBe(100);
	expect(redPixel(await second)).toBe(150);
	expect(infer).toHaveBeenCalledTimes(1);
	const inferredSource = infer.mock.calls[0]?.[0].source;
	expect(inferredSource).toBeInstanceOf(OffscreenCanvas);
	if (!(inferredSource instanceof OffscreenCanvas)) throw new Error("Expected a frozen canvas");
	expect(redPixel(inferredSource)).toBe(200);
});

test("inference failures reject the render and can be retried", async () => {
	const file = new File([], "clip.mp4");
	const source = sourceCanvas();
	infer.mockRejectedValueOnce(new Error("model unavailable"));
	const render = () => renderBackgroundStage({ source, file, frameTime: 0, params: { dim: 0.5 } });
	await expect(render()).rejects.toThrow("Background separation failed");
	expect(redPixel(await render())).toBe(100);
	expect(infer).toHaveBeenCalledTimes(2);
});

test("explicit cache clear recomputes the same media frame", async () => {
	const file = new File([], "clip.mp4");
	const source = sourceCanvas();
	const render = () => renderBackgroundStage({ source, file, frameTime: 0, params: { dim: 0.5 } });
	await render();
	clearBackgroundMaskCache();
	await render();
	expect(infer).toHaveBeenCalledTimes(2);
});

test("real canvas blur preserves a solid background at image edges", () => {
	const source = sourceCanvas({ width: 64, height: 64 });
	const result = compositeBackground({
		source, mask: backgroundMask,
		params: { ...DEFAULT_BACKGROUND_PARAMETERS, blur: 0.6, dim: 0.3 },
	});
	const context = result.getContext("2d");
	if (!context) throw new Error("Test needs a 2D canvas");
	for (const [x, y] of [[0, 0], [63, 63], [32, 32]]) {
		const pixel = context.getImageData(x, y, 1, 1).data;
		expect(Math.abs(pixel[0] - 140)).toBeLessThanOrEqual(1);
		expect(pixel[3]).toBe(255);
	}
});

test("removal returns a canvas whose background is transparent, not an opaque fill", () => {
	const source = sourceCanvas({ width: 2, height: 1 });
	const result = compositeBackground({
		source, mask: { data: new Float32Array([1, 0]), width: 2, height: 1 },
		params: { ...DEFAULT_BACKGROUND_PARAMETERS, remove: 1 },
	});
	const context = result.getContext("2d");
	if (!context) throw new Error("Test needs a 2D canvas");
	const pixels = context.getImageData(0, 0, 2, 1).data;
	expect([pixels[3], pixels[7]]).toEqual([255, 0]);
});

test("removal alone is not bypassed by the resolve stage, and the canvas it returns keeps its transparency", async () => {
	registerDefaultEffects();
	// Person on pixel 0, background on pixel 1.
	infer.mockResolvedValue({ data: new Float32Array([1, 0]), width: 2, height: 1 });
	const frame = sourceCanvas({ width: 2, height: 1 });
	const file = new File([], "clip.mp4");
	const decoded = spyOn(videoCache, "getFrameAt").mockResolvedValue({
		canvas: frame, timestamp: 0.1, duration: 1, contentVersion: 7,
	});
	const effect = {
		id: "background",
		type: "background",
		enabled: true,
		// Every other amount is neutral, so only removal is work here.
		params: {
			remove: 1,
			blur: 0,
			dim: 0,
			desaturate: 0,
			subjectExposure: 0,
			subjectContrast: 0,
		},
	};
	const video = new VideoNode({
		mediaId: "clip", file, url: "blob:clip", duration: 10, timeOffset: 0,
		trimStart: 0, trimEnd: 0, opacity: 1, effects: [effect],
		transform: { scaleX: 1, scaleY: 1, position: { x: 0, y: 0 }, rotate: 0 },
	});
	const root = new RootNode({ duration: 10 }).add(video);
	// Resolution/descriptor code only needs dimensions, not a GPU instance.
	// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
	const renderer = { width: 2, height: 1 } as CanvasRenderer;
	try {
		await resolveRenderTree({ node: root, renderer, time: 0.1 });
		const source = video.resolved?.source;
		if (!(source instanceof OffscreenCanvas)) throw new Error("Expected a composited canvas");
		expect(source).not.toBe(frame);
		expect(infer).toHaveBeenCalledTimes(1);
		const context = source.getContext("2d");
		if (!context) throw new Error("Test needs a 2D canvas");
		const pixels = context.getImageData(0, 0, 2, 1).data;
		// Not painted over an opaque fill: the background pixel is fully transparent.
		expect([pixels[3], pixels[7]]).toEqual([255, 0]);
		expect([...pixels.subarray(0, 3)]).toEqual([200, 0, 0]);
	} finally {
		decoded.mockRestore();
	}
});

test("shared render resolution passes treated pixels to the WASM texture descriptor and bypasses disabled effects", async () => {
	registerDefaultEffects();
	const source = sourceCanvas();
	const file = new File([], "clip.mp4");
	const decoded = spyOn(videoCache, "getFrameAt").mockResolvedValue({
		canvas: source, timestamp: 0.1, duration: 1, contentVersion: 7,
	});
	const effect = { id: "background", type: "background", enabled: true, params: { dim: 0.5, remove: 0 } };
	const video = new VideoNode({
		mediaId: "clip", file, url: "blob:clip", duration: 10, timeOffset: 0,
		trimStart: 0, trimEnd: 0, opacity: 1, effects: [effect],
		transform: { scaleX: 1, scaleY: 1, position: { x: 0, y: 0 }, rotate: 0 },
	});
	const root = new RootNode({ duration: 10 }).add(video);
	// Resolution/descriptor code only needs dimensions, not a GPU instance.
	// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
	const renderer = { width: 2, height: 2 } as CanvasRenderer;
	try {
		await resolveRenderTree({ node: root, renderer, time: 0.1 });
		const { textures } = await buildFrameDescriptor({ node: root, renderer });
		const texture = textures[0];
		if (texture.kind !== "external" || !(texture.source instanceof OffscreenCanvas)) {
			throw new Error("Expected external canvas texture");
		}
		expect(redPixel(texture.source)).toBe(100);
		expect(texture.source).not.toBe(source);
		expect(texture.contentVersion).toBe(7);
		// Two timeline times inside the same decoded frame share the same mask.
		await resolveRenderTree({ node: root, renderer, time: 0.2 });
		expect(infer).toHaveBeenCalledTimes(1);
		effect.enabled = false;
		await resolveRenderTree({ node: root, renderer, time: 0.2 });
		expect(video.resolved?.source).toBe(source);
		expect(infer).toHaveBeenCalledTimes(1);
		effect.enabled = true;
		effect.params.dim = 0;
		await resolveRenderTree({ node: root, renderer, time: 0.2 });
		expect(video.resolved?.source).toBe(source);
		expect(infer).toHaveBeenCalledTimes(1);
		// Removal alone is work for the stage even when every other amount is zero.
		effect.params.remove = 1;
		await resolveRenderTree({ node: root, renderer, time: 0.2 });
		expect(video.resolved?.source).not.toBe(source);
	} finally {
		decoded.mockRestore();
	}
});
