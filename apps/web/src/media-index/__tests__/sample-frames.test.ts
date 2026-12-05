import { describe, expect, test } from "bun:test";
import { type FrameSource, sampleFrames } from "../sample-frames";

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** A source whose seeks resolve only when the test says so. */
function gatedSource() {
	const seeks: number[] = [];
	const pending: (() => void)[] = [];
	let drawn = 0;
	const source: FrameSource = {
		seek: (seconds) => {
			seeks.push(seconds);
			return new Promise<void>((resolve) => {
				pending.push(resolve);
			});
		},
		draw: () => {
			drawn += 1;
			return new Uint8ClampedArray([drawn, 0, 0, 255]);
		},
	};
	const releaseNextSeek = () => {
		const resolve = pending.shift();
		resolve?.();
	};
	return { source, seeks, releaseNextSeek };
}

/** A source whose seeks resolve immediately. */
function instantSource() {
	const seeks: number[] = [];
	let drawn = 0;
	const source: FrameSource = {
		seek: async (seconds) => {
			seeks.push(seconds);
		},
		draw: () => {
			drawn += 1;
			return new Uint8ClampedArray([drawn, 0, 0, 255]);
		},
	};
	return { source, seeks };
}

describe("sampleFrames", () => {
	test("seeks in order, one frame at a time", async () => {
		const { source, seeks, releaseNextSeek } = gatedSource();
		const progress: number[] = [];
		const result = sampleFrames({
			source,
			times: [0, 1, 2],
			onProgress: (fraction) => progress.push(fraction),
		});

		await flush();
		expect(seeks).toEqual([0]);
		expect(progress).toEqual([]);

		releaseNextSeek();
		await flush();
		expect(seeks).toEqual([0, 1]);

		releaseNextSeek();
		await flush();
		expect(seeks).toEqual([0, 1, 2]);

		releaseNextSeek();
		const { times, frames } = await result;

		expect(times).toEqual([0, 1, 2]);
		expect(frames).toHaveLength(3);
		expect(frames.map((frame) => frame[0])).toEqual([1, 2, 3]);
		expect(progress).toEqual([1 / 3, 2 / 3, 1]);
		expect(progress.at(-1)).toBe(1);
	});

	test("returns a copy of the times it was given", async () => {
		const { source } = instantSource();
		const times = [0, 1];

		const result = await sampleFrames({ source, times });

		expect(result.times).toEqual(times);
		expect(result.times).not.toBe(times);
	});

	test("an empty plan draws nothing", async () => {
		const { source, seeks } = instantSource();
		const progress: number[] = [];

		const result = await sampleFrames({
			source,
			times: [],
			onProgress: (fraction) => progress.push(fraction),
		});

		expect(result).toEqual({ times: [], frames: [] });
		expect(seeks).toEqual([]);
		expect(progress).toEqual([]);
	});

	test("rejects with AbortError and stops seeking once aborted", async () => {
		const { source, seeks } = instantSource();
		const controller = new AbortController();
		let failure: unknown;

		try {
			await sampleFrames({
				source,
				times: [0, 1, 2, 3],
				signal: controller.signal,
				onProgress: (fraction) => {
					if (fraction >= 0.5) controller.abort();
				},
			});
		} catch (error) {
			failure = error;
		}

		expect(failure).toBeInstanceOf(DOMException);
		if (!(failure instanceof DOMException)) {
			throw new Error("expected the sampler to reject with a DOMException");
		}
		expect(failure.name).toBe("AbortError");
		expect(seeks).toEqual([0, 1]);
	});

	test("does not start seeking when already aborted", async () => {
		const { source, seeks } = instantSource();
		const controller = new AbortController();
		controller.abort();

		await expect(
			sampleFrames({ source, times: [0, 1], signal: controller.signal }),
		).rejects.toThrow("Aborted");
		expect(seeks).toEqual([]);
	});
});
