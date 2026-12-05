import { describe, expect, test } from "bun:test";
import { title, videoClip } from "@/editing/__tests__/fixtures";
import {
	chunkRanges,
	reversedFrameTimes,
	reversedName,
	reverseChannels,
	reverseRefusal,
} from "@/reverse/plan";

describe("reversed frame times", () => {
	test("walks the source backwards one frame at a time", () => {
		expect(
			reversedFrameTimes({ startSeconds: 2, endSeconds: 3, fps: 4 }),
		).toEqual([2.75, 2.5, 2.25, 2]);
	});

	test("a half second at 30 fps is 15 frames", () => {
		const times = reversedFrameTimes({
			startSeconds: 0,
			endSeconds: 0.5,
			fps: 30,
		});

		expect(times).toHaveLength(15);
		expect(times[0]).toBe(14 / 30);
		expect(times.at(-1)).toBe(0);
	});
});

describe("chunk ranges", () => {
	test("covers the count from the end backwards", () => {
		expect(chunkRanges({ count: 10, chunk: 4 })).toEqual([
			{ from: 6, to: 10 },
			{ from: 2, to: 6 },
			{ from: 0, to: 2 },
		]);
	});

	test("an exact chunk is one range", () => {
		expect(chunkRanges({ count: 4, chunk: 4 })).toEqual([{ from: 0, to: 4 }]);
	});

	test("nothing to cover is no ranges", () => {
		expect(chunkRanges({ count: 0, chunk: 4 })).toEqual([]);
	});
});

describe("reverse channels", () => {
	test("reverses a copy and leaves the input alone", () => {
		const input = [new Float32Array([1, 2, 3])];
		const reversed = reverseChannels({ channels: input });

		expect(Array.from(reversed[0])).toEqual([3, 2, 1]);
		expect(Array.from(input[0])).toEqual([1, 2, 3]);
	});
});

describe("reversed name", () => {
	test("keeps the base name and forces mp4", () => {
		expect(reversedName({ name: "clip.mov" })).toBe("clip (reversed).mp4");
		expect(reversedName({ name: "clip" })).toBe("clip (reversed).mp4");
	});
});

describe("reverse refusal", () => {
	test("a rerated clip has to go back to normal speed first", () => {
		const clip = {
			...videoClip({ id: "a", start: 0, duration: 10 }),
			retime: { rate: 2 },
		};

		expect(reverseRefusal({ element: clip })).toBe("speed-changed");
	});

	test("a clip over two minutes is too long", () => {
		expect(
			reverseRefusal({
				element: videoClip({ id: "a", start: 0, duration: 130 }),
			}),
		).toBe("too-long");
	});

	test("a text element is not a video", () => {
		expect(
			reverseRefusal({
				element: title({ id: "t", start: 0, duration: 3, content: "Hi" }),
			}),
		).toBe("not-video");
	});

	test("a short video clip at normal speed is allowed", () => {
		expect(
			reverseRefusal({
				element: videoClip({ id: "a", start: 0, duration: 10 }),
			}),
		).toBeNull();
	});
});
