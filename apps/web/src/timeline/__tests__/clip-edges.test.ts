import { describe, expect, test } from "bun:test";
import { clipEdgeJumpTarget, clipEdges } from "../clip-edges";
import type { SceneTracks } from "@/timeline/types";
import { mediaTime } from "@/wasm";

const PER_SECOND = 120_000;

function tracksWith({
	elements,
}: {
	elements: readonly { startTime: number; duration: number }[];
}): SceneTracks {
	return {
		main: {
			id: "main",
			name: "Main",
			type: "video",
			muted: false,
			hidden: false,
			elements: elements.map((element, index) => ({
				id: `clip-${index}`,
				name: `Clip ${index}`,
				type: "video",
				mediaId: `media-${index}`,
				startTime: mediaTime({ ticks: element.startTime }),
				duration: mediaTime({ ticks: element.duration }),
				trimStart: mediaTime({ ticks: 0 }),
				trimEnd: mediaTime({ ticks: 0 }),
				params: { opacity: 1, volume: 0 },
			})),
		},
		overlay: [],
		audio: [],
	};
}

const edges = [0, PER_SECOND, PER_SECOND * 3];

describe("clipEdges", () => {
	test("returns every clip start and end, ascending", () => {
		const tracks = tracksWith({
			elements: [
				{ startTime: 0, duration: 120_000 },
				{ startTime: 120_000, duration: 240_000 },
			],
		});

		expect(clipEdges({ tracks })).toEqual([0, 120_000, 360_000]);
	});

	test("returns an empty array when there are no clips", () => {
		expect(clipEdges({ tracks: tracksWith({ elements: [] }) })).toEqual([]);
	});
});

describe("clipEdgeJumpTarget", () => {
	test("jumps forward to the next edge", () => {
		expect(
			clipEdgeJumpTarget({ edges, time: 120_000, direction: "next" }),
		).toBe(360_000);
	});

	test("jumps back to the previous edge", () => {
		expect(
			clipEdgeJumpTarget({ edges, time: 120_000, direction: "previous" }),
		).toBe(0);
	});

	test("jumps forward over a playhead between edges", () => {
		expect(clipEdgeJumpTarget({ edges, time: 50_000, direction: "next" })).toBe(
			120_000,
		);
	});

	test("jumps back over a playhead between edges", () => {
		expect(
			clipEdgeJumpTarget({ edges, time: 50_000, direction: "previous" }),
		).toBe(0);
	});

	test("returns undefined when there is no edge after the last one", () => {
		expect(
			clipEdgeJumpTarget({ edges, time: 360_000, direction: "next" }),
		).toBeUndefined();
	});

	test("returns undefined when there is no edge before the first one", () => {
		expect(
			clipEdgeJumpTarget({ edges, time: 0, direction: "previous" }),
		).toBeUndefined();
	});
});
