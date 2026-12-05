import { describe, expect, test } from "bun:test";
import { planCloseGaps } from "@/timeline/close-gaps";
import { mediaTime } from "@/wasm";

const TRACK_ID = "main-track";

type Element = {
	id: string;
	startTime: number;
	duration: number;
};

function buildElement({ id, startTime, duration }: Element): {
	id: string;
	startTime: ReturnType<typeof mediaTime>;
	duration: ReturnType<typeof mediaTime>;
} {
	return {
		id,
		startTime: mediaTime({ ticks: startTime }),
		duration: mediaTime({ ticks: duration }),
	};
}

describe("planCloseGaps", () => {
	test("slides each clip back into the end of the previous one", () => {
		const moves = planCloseGaps({
			trackId: TRACK_ID,
			elements: [
				buildElement({ id: "a", startTime: 0, duration: 120_000 }),
				buildElement({ id: "b", startTime: 240_000, duration: 120_000 }),
				buildElement({ id: "c", startTime: 480_000, duration: 60_000 }),
			],
		});

		expect(moves).toEqual([
			{
				sourceTrackId: TRACK_ID,
				targetTrackId: TRACK_ID,
				elementId: "b",
				newStartTime: mediaTime({ ticks: 120_000 }),
			},
			{
				sourceTrackId: TRACK_ID,
				targetTrackId: TRACK_ID,
				elementId: "c",
				newStartTime: mediaTime({ ticks: 240_000 }),
			},
		]);
	});

	test("pulls a first clip that starts late back to zero", () => {
		const moves = planCloseGaps({
			trackId: TRACK_ID,
			elements: [buildElement({ id: "a", startTime: 60_000, duration: 10 })],
		});

		expect(moves).toEqual([
			{
				sourceTrackId: TRACK_ID,
				targetTrackId: TRACK_ID,
				elementId: "a",
				newStartTime: mediaTime({ ticks: 0 }),
			},
		]);
	});

	test("returns no moves when the track is already gapless", () => {
		const moves = planCloseGaps({
			trackId: TRACK_ID,
			elements: [
				buildElement({ id: "a", startTime: 0, duration: 100 }),
				buildElement({ id: "b", startTime: 100, duration: 100 }),
			],
		});

		expect(moves).toEqual([]);
	});

	test("returns no moves for an empty track", () => {
		expect(planCloseGaps({ trackId: TRACK_ID, elements: [] })).toEqual([]);
	});

	test("sorts a copy and leaves the input untouched", () => {
		const unsorted = [
			buildElement({ id: "c", startTime: 480_000, duration: 60_000 }),
			buildElement({ id: "a", startTime: 0, duration: 120_000 }),
			buildElement({ id: "b", startTime: 240_000, duration: 120_000 }),
		];
		const before = structuredClone(unsorted);

		const unsortedMoves = planCloseGaps({
			trackId: TRACK_ID,
			elements: unsorted,
		});
		const sortedMoves = planCloseGaps({
			trackId: TRACK_ID,
			elements: [
				buildElement({ id: "a", startTime: 0, duration: 120_000 }),
				buildElement({ id: "b", startTime: 240_000, duration: 120_000 }),
				buildElement({ id: "c", startTime: 480_000, duration: 60_000 }),
			],
		});

		expect(unsortedMoves).toEqual(sortedMoves);
		expect(unsorted).toEqual(before);
	});

	test("leaves overlapping clips where they are", () => {
		const moves = planCloseGaps({
			trackId: TRACK_ID,
			elements: [
				buildElement({ id: "a", startTime: 0, duration: 200 }),
				buildElement({ id: "b", startTime: 100, duration: 50 }),
				buildElement({ id: "c", startTime: 400, duration: 10 }),
			],
		});

		expect(moves).toEqual([
			{
				sourceTrackId: TRACK_ID,
				targetTrackId: TRACK_ID,
				elementId: "c",
				newStartTime: mediaTime({ ticks: 200 }),
			},
		]);
	});
});
