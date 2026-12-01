import { describe, expect, mock, test } from "bun:test";
import { createPreviewFrameRenderer } from "../preview-frame-renderer";

describe("preview frame rendering", () => {
	test("reports a rejection and retries the same frame and scene", async () => {
		const failure = new Error("GPU unavailable");
		const onError = mock();
		const renderFrame = createPreviewFrameRenderer({ onError });
		const render = mock()
			.mockRejectedValueOnce(failure)
			.mockResolvedValue(undefined);
		const next = { renderer: { render }, node: {}, frame: 7, time: 700 };

		await expect(renderFrame(next)).resolves.toBeUndefined();
		expect(onError).toHaveBeenCalledWith(failure);
		await renderFrame(next);
		expect(render).toHaveBeenCalledTimes(2);
		await renderFrame(next);
		expect(render).toHaveBeenCalledTimes(2);
	});

	test("releases the rendering guard after a synchronous throw", async () => {
		const failure = new Error("renderer disposed");
		const onError = mock();
		const renderFrame = createPreviewFrameRenderer({ onError });
		const render = mock()
			.mockImplementationOnce(() => {
				throw failure;
			})
			.mockResolvedValue(undefined);
		const next = { renderer: { render }, node: {}, frame: 7, time: 700 };

		await expect(renderFrame(next)).resolves.toBeUndefined();
		expect(onError).toHaveBeenCalledWith(failure);
		await renderFrame(next);
		expect(render).toHaveBeenCalledTimes(2);
	});

	test("serializes rendering and only deduplicates a successful identity", async () => {
		let finish!: () => void;
		const pending = new Promise<void>((resolve) => {
			finish = resolve;
		});
		const render = mock()
			.mockReturnValueOnce(pending)
			.mockResolvedValue(undefined);
		const renderFrame = createPreviewFrameRenderer();
		const next = { renderer: { render }, node: {}, frame: 7, time: 700 };

		const first = renderFrame(next);
		await renderFrame({ ...next, frame: 8, time: 800 });
		expect(render).toHaveBeenCalledTimes(1);
		finish();
		await first;
		await renderFrame(next);
		expect(render).toHaveBeenCalledTimes(1);
		const nextFrame = { ...next, frame: 8, time: 800 };
		await renderFrame(nextFrame);
		expect(render).toHaveBeenCalledTimes(2);
		const nextScene = { ...nextFrame, node: {} };
		await renderFrame(nextScene);
		expect(render).toHaveBeenCalledTimes(3);
		await renderFrame({ ...nextScene, renderer: { render } });
		expect(render).toHaveBeenCalledTimes(4);
	});
});
