import { describe, expect, test } from "bun:test";
import { TICKS_PER_SECOND, mediaTime, mediaTimeFromSeconds } from "@/wasm";
import {
	clampExportRange,
	frameTimes,
	selectionExportRange,
	sliceChannels,
	type ExportRange,
} from "../range";

const seconds = (value: number) => mediaTimeFromSeconds({ seconds: value });

const ramp = (length: number): Float32Array =>
	Float32Array.from({ length }, (_, index) => index);

describe("selectionExportRange", () => {
	test("spans from the earliest clip start to the latest clip end", () => {
		const range = selectionExportRange({
			elements: [
				{ startTime: seconds(10), duration: seconds(2) },
				{ startTime: seconds(0), duration: seconds(4) },
			],
		});

		expect(range).toEqual({ start: seconds(0), end: seconds(12) });
	});

	test("is null when nothing is selected", () => {
		expect(selectionExportRange({ elements: [] })).toBeNull();
	});
});

describe("clampExportRange", () => {
	const totalDuration = seconds(10);

	test("leaves a range that already sits inside the timeline alone", () => {
		const range = { start: seconds(2), end: seconds(5) };

		expect(clampExportRange({ range, totalDuration })).toEqual(range);
	});

	test("cuts a range that runs past the end of the timeline", () => {
		const range = { start: seconds(8), end: seconds(14) };

		expect(clampExportRange({ range, totalDuration })).toEqual({
			start: seconds(8),
			end: seconds(10),
		});
	});

	test("is null when nothing is left after clamping", () => {
		const range = { start: seconds(11), end: seconds(14) };

		expect(clampExportRange({ range, totalDuration })).toBeNull();
	});
});

describe("frameTimes", () => {
	const ticksPerFrame = 1000;

	test("returns one time per whole frame in the range", () => {
		const range: ExportRange = {
			start: mediaTime({ ticks: 2000 }),
			end: mediaTime({ ticks: 10000 }),
		};

		const times = frameTimes({ range, ticksPerFrame });

		expect(times).toHaveLength(8);
		expect(times[0]).toBe(mediaTime({ ticks: 2000 }));
		expect(times[times.length - 1]).toBe(mediaTime({ ticks: 9000 }));
	});
});

describe("sliceChannels", () => {
	test("keeps exactly the samples the range covers, as a copy", () => {
		const channel = ramp(10);
		const range: ExportRange = {
			start: mediaTime({ ticks: 3 }),
			end: mediaTime({ ticks: 7 }),
		};

		// One sample per tick makes the expected indices unambiguous.
		const [sliced] = sliceChannels({
			channels: [channel],
			sampleRate: TICKS_PER_SECOND,
			range,
		});

		expect(Array.from(sliced)).toEqual([3, 4, 5, 6]);
		expect(sliced).not.toBe(channel);
		expect(Array.from(channel)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
	});
});
