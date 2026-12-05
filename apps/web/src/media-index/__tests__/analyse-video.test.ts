import { describe, expect, test } from "bun:test";
import { findSceneCuts } from "../analyse-video";
import type { FrameSource } from "../sample-frames";
import { sampleSize } from "../sample-times";

const WIDTH = 64;
const HEIGHT = 36;
const DURATION = 6;

/** Solid 64x36 frames: red before 2 s, blue for 2-4 s, green after. */
function colourAt({ seconds }: { seconds: number }): {
	red: number;
	green: number;
	blue: number;
} {
	if (seconds < 2) return { red: 255, green: 0, blue: 0 };
	if (seconds < 4) return { red: 0, green: 0, blue: 255 };
	return { red: 0, green: 255, blue: 0 };
}

function solidFrame({
	red,
	green,
	blue,
	width = WIDTH,
	height = HEIGHT,
}: {
	red: number;
	green: number;
	blue: number;
	width?: number;
	height?: number;
}): Uint8ClampedArray {
	const pixels = width * height;
	const frame = new Uint8ClampedArray(pixels * 4);
	for (let pixel = 0; pixel < pixels; pixel++) {
		frame[pixel * 4] = red;
		frame[pixel * 4 + 1] = green;
		frame[pixel * 4 + 2] = blue;
		frame[pixel * 4 + 3] = 255;
	}
	return frame;
}

/** A fake source that draws the colour of whichever second it was seeked to. */
function sceneSource({
	width = WIDTH,
	height = HEIGHT,
}: {
	width?: number;
	height?: number;
} = {}) {
	let current = 0;
	const seeks: number[] = [];
	const bufferLengths: number[] = [];
	const source: FrameSource = {
		seek: async (seconds) => {
			current = seconds;
			seeks.push(seconds);
		},
		draw: () => {
			const frame = solidFrame({
				...colourAt({ seconds: current }),
				width,
				height,
			});
			bufferLengths.push(frame.length);
			return frame;
		},
	};
	return { source, seeks, bufferLengths };
}

describe("findSceneCuts", () => {
	test("finds the cuts at 2 s and 4 s in a six second clip", async () => {
		const { source } = sceneSource();

		const cuts = await findSceneCuts({
			source,
			duration: DURATION,
			videoWidth: 640,
			videoHeight: 360,
		});

		expect(cuts.map((cut) => cut.time)).toEqual([2, 4]);
	});

	test("reports progress up to one", async () => {
		const { source, seeks } = sceneSource();
		const progress: number[] = [];

		await findSceneCuts({
			source,
			duration: DURATION,
			videoWidth: 640,
			videoHeight: 360,
			onProgress: (fraction) => progress.push(fraction),
		});

		// 4 fps over six seconds.
		expect(seeks).toHaveLength(24);
		expect(progress).toHaveLength(24);
		expect(progress.at(-1)).toBe(1);
	});

	test("samples a 1920x1080 video at 64x36", async () => {
		const size = sampleSize({ videoWidth: 1920, videoHeight: 1080 });
		expect(size).toEqual({ width: WIDTH, height: HEIGHT });

		const { source, bufferLengths } = sceneSource(size);

		const cuts = await findSceneCuts({
			source,
			duration: DURATION,
			videoWidth: 1920,
			videoHeight: 1080,
		});

		expect(bufferLengths.length).toBeGreaterThan(0);
		for (const length of bufferLengths) {
			expect(length).toBe(WIDTH * HEIGHT * 4);
		}
		expect(cuts.map((cut) => cut.time)).toEqual([2, 4]);
	});

	test("an aborted signal rejects with AbortError", async () => {
		const { source, seeks } = sceneSource();
		const controller = new AbortController();
		let failure: unknown;

		try {
			await findSceneCuts({
				source,
				duration: DURATION,
				videoWidth: 640,
				videoHeight: 360,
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
			throw new Error("expected the analysis to reject with a DOMException");
		}
		expect(failure.name).toBe("AbortError");
		expect(seeks).toHaveLength(12);
	});
});
