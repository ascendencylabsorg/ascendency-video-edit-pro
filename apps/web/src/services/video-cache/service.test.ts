import { describe, expect, test } from "bun:test";
import type { WrappedCanvas } from "mediabunny";
import { VideoCache, type DecodedFrame } from "./service";

interface FixtureSink {
	input: { dispose(): void };
	sink: {
		canvases(time: number): AsyncGenerator<WrappedCanvas, void, unknown>;
	};
	iterator: AsyncGenerator<WrappedCanvas, void, unknown> | null;
	currentFrame: DecodedFrame | null;
	nextFrame: DecodedFrame | null;
	lastTime: number;
	prefetching: boolean;
	prefetchPromise: Promise<void> | null;
}

function fixture() {
	const cache = new VideoCache();
	// The cache only stores this canvas identity; it never calls a canvas API.
	// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
	const canvas = { width: 2, height: 2 } as unknown as OffscreenCanvas;
	const file = new File([], "fixture.mp4");
	const mediaId = "fixture-video";
	const seeks: number[] = [];
	let disposed = 0;

	function install() {
		const data: FixtureSink = {
			input: {
				dispose() {
					disposed++;
				},
			},
			sink: {
				async *canvases(time) {
					seeks.push(time);
					const start = Math.floor(time * 10);
					for (let index = start; index < start + 20; index++) {
						yield { canvas, timestamp: index / 10, duration: 0.1 };
					}
				},
			},
			iterator: null,
			currentFrame: null,
			nextFrame: null,
			lastTime: -1,
			prefetching: false,
			prefetchPromise: null,
		};
		// Inject the decoder boundary without replacing mediabunny for other tests.
		// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
		const state = cache as unknown as { sinks: Map<string, FixtureSink> };
		state.sinks.set(mediaId, data);
		return data;
	}

	return {
		cache,
		canvas,
		mediaId,
		seeks,
		install,
		disposed: () => disposed,
		frame: (time: number) => cache.getFrameAt({ mediaId, file, time }),
	};
}

describe("decoded frame content versions", () => {
	test("versions every seek, prefetch and iterator result while cached reads stay stable", async () => {
		const video = fixture();
		const data = video.install();
		try {
			const first = await video.frame(0);
			await data.prefetchPromise;
			expect(first?.contentVersion).toBe(1);
			expect(data.nextFrame?.contentVersion).toBe(2);

			expect(await video.frame(0.05)).toBe(first);
			expect(data.nextFrame?.contentVersion).toBe(2);

			const prefetched = data.nextFrame;
			expect(await video.frame(0.15)).toBe(prefetched);
			await data.prefetchPromise;
			expect(data.currentFrame?.contentVersion).toBe(2);
			expect(data.nextFrame?.contentVersion).toBe(3);

			// Consume the prefetched frame and iterate through several decoded
			// results. All seven consumed results must have distinct versions,
			// even though every one uses exactly the same canvas object.
			const iterated = await video.frame(0.65);
			await data.prefetchPromise;
			expect(iterated?.timestamp).toBe(0.6);
			expect(iterated?.canvas).toBe(video.canvas);
			expect(iterated?.contentVersion).toBe(7);
			expect(data.nextFrame?.contentVersion).toBe(8);
			expect(await video.frame(0.66)).toBe(iterated);
			expect(data.nextFrame?.contentVersion).toBe(8);
			expect(video.seeks).toEqual([0]);
		} finally {
			video.cache.clearAll();
		}
	});

	test("re-seeking the same timestamp and clearing a video never reuse a content version", async () => {
		const video = fixture();
		let data = video.install();
		try {
			const first = await video.frame(0);
			await data.prefetchPromise;
			const distant = await video.frame(4);
			await data.prefetchPromise;
			const revisited = await video.frame(0);
			await data.prefetchPromise;

			expect(video.seeks).toEqual([0, 4, 0]);
			expect(revisited?.timestamp).toBe(first?.timestamp);
			expect(revisited?.canvas).toBe(first?.canvas);
			expect(first?.contentVersion).toBe(1);
			// The forward jump first promotes the cached frame and prefetches
			// one more result (version 3), then seeks to the distant frame.
			expect(distant?.contentVersion).toBe(4);
			expect(revisited?.contentVersion).toBe(6);
			expect(data.nextFrame?.contentVersion).toBe(7);

			video.cache.clearVideo({ mediaId: video.mediaId });
			expect(video.disposed()).toBe(1);
			data = video.install();
			const reopened = await video.frame(0);
			await data.prefetchPromise;
			expect(reopened?.canvas).toBe(first?.canvas);
			expect(reopened?.timestamp).toBe(first?.timestamp);
			expect(reopened?.contentVersion).toBe(8);
			expect(data.nextFrame?.contentVersion).toBe(9);
		} finally {
			video.cache.clearAll();
		}
	});
});
