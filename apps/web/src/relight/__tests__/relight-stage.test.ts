import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { Canvas } from "@napi-rs/canvas";
import * as segmentation from "@/services/segmentation/person-segmentation";
import { clearBackgroundMaskCache } from "@/services/renderer/background-stage";
import { renderRelightStage } from "@/services/renderer/relight-stage";
import { DEFAULT_RELIGHT_PARAMETERS } from "@/effects/definitions/relight";

const originalCanvas = globalThis.OffscreenCanvas;
const personMask = { data: new Float32Array([1]), width: 1, height: 1 };
let infer: ReturnType<typeof spyOn<typeof segmentation, "segmentPerson">>;

beforeEach(() => {
	// Native Canvas implements the 2D operations under test, without a browser.
	// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
	globalThis.OffscreenCanvas = Canvas as unknown as typeof OffscreenCanvas;
	clearBackgroundMaskCache();
	infer = spyOn(segmentation, "segmentPerson").mockResolvedValue(personMask);
});

afterEach(() => {
	infer.mockRestore();
	clearBackgroundMaskCache();
	globalThis.OffscreenCanvas = originalCanvas;
});

function sourceCanvas({
	width = 2,
	height = 2,
	grey = 100,
} = {}): OffscreenCanvas {
	const source = new OffscreenCanvas(width, height);
	const context = source.getContext("2d");
	if (!context) throw new Error("Test needs a 2D canvas");
	context.fillStyle = `rgb(${grey},${grey},${grey})`;
	context.fillRect(0, 0, width, height);
	return source;
}

function pixel({
	source,
	x = 0,
	y = 0,
}: {
	source: OffscreenCanvas;
	x?: number;
	y?: number;
}): Uint8ClampedArray {
	const context = source.getContext("2d");
	if (!context) throw new Error("Test needs a 2D canvas");
	return context.getImageData(x, y, 1, 1).data;
}

test("relights the person and shares one cached mask across calls at the same frame", async () => {
	const file = new File([], "clip.mp4");
	const source = sourceCanvas();
	const params = { ...DEFAULT_RELIGHT_PARAMETERS, strength: 0.8 };

	const first = await renderRelightStage({
		source,
		file,
		frameTime: 0.5,
		params,
	});
	const second = await renderRelightStage({
		source,
		file,
		frameTime: 0.5,
		params,
	});

	expect(infer).toHaveBeenCalledTimes(1);
	expect(first).not.toBe(source);
	// The whole frame is the person here, so the lit pixel is brighter than the flat grey source.
	expect(pixel({ source: first })[0]).toBeGreaterThan(100);
	expect(pixel({ source: second })[0]).toBe(pixel({ source: first })[0]);
	expect(pixel({ source })[0]).toBe(100);
});

test("a fail-closed mask error surfaces and can be retried", async () => {
	const file = new File([], "clip.mp4");
	const source = sourceCanvas();
	infer.mockRejectedValueOnce(new Error("model unavailable"));
	const params = { ...DEFAULT_RELIGHT_PARAMETERS, strength: 0.8 };

	await expect(
		renderRelightStage({ source, file, frameTime: 0, params }),
	).rejects.toThrow("Background separation failed");
	const output = await renderRelightStage({
		source,
		file,
		frameTime: 0,
		params,
	});
	expect(pixel({ source: output })[0]).toBeGreaterThan(100);
	expect(infer).toHaveBeenCalledTimes(2);
});

test("neutral parameters skip nothing in the stage, but leave the frame untouched", async () => {
	const file = new File([], "clip.mp4");
	const source = sourceCanvas();
	const output = await renderRelightStage({
		source,
		file,
		frameTime: 0,
		params: {
			...DEFAULT_RELIGHT_PARAMETERS,
			strength: 0,
			ambient: 0,
			warmth: 0.6,
		},
	});

	expect([...pixel({ source: output })]).toEqual([100, 100, 100, 255]);
});
