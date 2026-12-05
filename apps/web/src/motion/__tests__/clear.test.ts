import { describe, expect, test } from "bun:test";
import type {
	ElementAnimations,
	ScalarAnimationChannel,
} from "@/animation/types";
import { mediaTime } from "@/wasm";
import {
	hasMotion,
	MOTION_PATHS,
	motionElementIds,
	withoutMotion,
} from "../clear";

function channelAt({
	time,
	value,
}: {
	time: number;
	value: number;
}): ScalarAnimationChannel {
	return {
		keys: [
			{
				id: `key-${time}`,
				time: mediaTime({ ticks: time }),
				value,
				segmentToNext: "linear",
				tangentMode: "flat",
			},
		],
	};
}

describe("MOTION_PATHS", () => {
	test("lists the six paths the motion presets animate, in plan order", () => {
		expect(MOTION_PATHS).toEqual([
			"transform.positionX",
			"transform.positionY",
			"transform.scaleX",
			"transform.scaleY",
			"transform.rotate",
			"opacity",
		]);
	});
});

describe("hasMotion", () => {
	test("is false without animations or without motion keys", () => {
		expect(hasMotion({ animations: undefined })).toBe(false);
		expect(hasMotion({ animations: {} })).toBe(false);
		expect(
			hasMotion({
				animations: { volume: channelAt({ time: 0, value: 0.5 }) },
			}),
		).toBe(false);
	});

	test("is true when any motion path holds a key", () => {
		expect(
			hasMotion({
				animations: { opacity: channelAt({ time: 0, value: 0 }) },
			}),
		).toBe(true);
		expect(
			hasMotion({
				animations: {
					volume: channelAt({ time: 0, value: 0.5 }),
					"transform.rotate": channelAt({ time: 0, value: 10 }),
				},
			}),
		).toBe(true);
	});

	test("is false for a motion channel with zero keys", () => {
		expect(
			hasMotion({
				animations: { "transform.scaleX": { keys: [] } },
			}),
		).toBe(false);
	});
});

describe("motionElementIds", () => {
	test("lists the ids with motion, ordered by start time", () => {
		const elements = [
			{
				id: "B",
				startTime: mediaTime({ ticks: 240_000 }),
				animations: {
					"transform.positionY": channelAt({ time: 0, value: 100 }),
				},
			},
			{
				id: "A",
				startTime: mediaTime({ ticks: 0 }),
				animations: { opacity: channelAt({ time: 0, value: 0 }) },
			},
			{
				id: "C",
				startTime: mediaTime({ ticks: 480_000 }),
			},
		];

		expect(motionElementIds({ elements })).toEqual(["A", "B"]);
	});

	test("excludes a clip that only has a volume channel", () => {
		expect(
			motionElementIds({
				elements: [
					{
						id: "audio-only",
						startTime: mediaTime({ ticks: 0 }),
						animations: { volume: channelAt({ time: 0, value: 0.5 }) },
					},
				],
			}),
		).toEqual([]);
	});

	test("empty track yields no ids", () => {
		expect(motionElementIds({ elements: [] })).toEqual([]);
	});

	test("leaves the input list and its elements untouched", () => {
		const elements = [
			{
				id: "B",
				startTime: mediaTime({ ticks: 240_000 }),
				animations: {
					"transform.positionY": channelAt({ time: 0, value: 100 }),
				},
			},
			{
				id: "A",
				startTime: mediaTime({ ticks: 0 }),
				animations: { opacity: channelAt({ time: 0, value: 0 }) },
			},
		];
		const snapshot = structuredClone(elements);

		motionElementIds({ elements });

		expect(elements).toEqual(snapshot);
		expect(elements.map((element) => element.id)).toEqual(["B", "A"]);
	});
});

describe("withoutMotion", () => {
	test("keeps non-motion channels by reference and leaves the input alone", () => {
		const volume = channelAt({ time: 0, value: 0.5 });
		const animations: ElementAnimations = {
			"transform.scaleX": channelAt({ time: 0, value: 1 }),
			opacity: channelAt({ time: 0, value: 0 }),
			volume,
		};
		const snapshot = structuredClone(animations);

		const result = withoutMotion({ animations });

		expect(result).toBeDefined();
		expect(Object.keys(result ?? {})).toEqual(["volume"]);
		expect(result?.volume).toBe(volume);
		expect(animations).toEqual(snapshot);
		expect(hasMotion({ animations: result })).toBe(false);
	});

	test("returns undefined when the input held only motion keys", () => {
		expect(
			withoutMotion({
				animations: {
					"transform.positionX": channelAt({ time: 0, value: 100 }),
					opacity: channelAt({ time: 0, value: 0 }),
				},
			}),
		).toBeUndefined();
	});

	test("undefined stays undefined", () => {
		expect(withoutMotion({ animations: undefined })).toBeUndefined();
	});
});
