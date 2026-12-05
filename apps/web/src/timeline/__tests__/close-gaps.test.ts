import { describe, expect, test } from "bun:test";
import { planCloseGaps, planCloseGapsAllTracks } from "@/timeline/close-gaps";
import type {
	AudioElement,
	AudioTrack,
	OverlayTrack,
	SceneTracks,
	VideoElement,
	VideoTrack,
} from "@/timeline/types";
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

function buildVideoElement({ id, startTime, duration }: Element): VideoElement {
	return {
		id,
		type: "video",
		name: id,
		mediaId: `media_${id}`,
		startTime: mediaTime({ ticks: startTime }),
		duration: mediaTime({ ticks: duration }),
		trimStart: mediaTime({ ticks: 0 }),
		trimEnd: mediaTime({ ticks: 0 }),
		params: { opacity: 1, volume: 0 },
	};
}

function buildAudioElement({ id, startTime, duration }: Element): AudioElement {
	return {
		id,
		type: "audio",
		name: id,
		sourceType: "upload",
		mediaId: `media_${id}`,
		startTime: mediaTime({ ticks: startTime }),
		duration: mediaTime({ ticks: duration }),
		trimStart: mediaTime({ ticks: 0 }),
		trimEnd: mediaTime({ ticks: 0 }),
		params: { opacity: 1, volume: 0 },
	};
}

function videoTrack({
	id,
	elements,
}: {
	id: string;
	elements: VideoElement[];
}): VideoTrack {
	return { id, name: id, type: "video", muted: false, hidden: false, elements };
}

function audioTrack({
	id,
	elements,
}: {
	id: string;
	elements: AudioElement[];
}): AudioTrack {
	return { id, name: id, type: "audio", muted: false, elements };
}

function overlayTrack({
	id,
	elements,
}: {
	id: string;
	elements: VideoElement[];
}): OverlayTrack {
	return { id, name: id, type: "video", muted: false, hidden: false, elements };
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

describe("planCloseGapsAllTracks", () => {
	test("closes main, then each overlay, skipping a gapless audio track", () => {
		const tracks: SceneTracks = {
			main: videoTrack({
				id: "main",
				elements: [
					buildVideoElement({ id: "a", startTime: 0, duration: 100 }),
					buildVideoElement({ id: "b", startTime: 200, duration: 100 }),
				],
			}),
			overlay: [
				overlayTrack({
					id: "overlay-1",
					elements: [
						buildVideoElement({ id: "c", startTime: 0, duration: 50 }),
						buildVideoElement({ id: "d", startTime: 100, duration: 50 }),
					],
				}),
			],
			audio: [
				audioTrack({
					id: "audio-1",
					elements: [
						buildAudioElement({ id: "e", startTime: 0, duration: 10 }),
						buildAudioElement({ id: "f", startTime: 10, duration: 10 }),
					],
				}),
			],
		};

		const moves = planCloseGapsAllTracks({ tracks });

		expect(moves).toEqual([
			{
				sourceTrackId: "main",
				targetTrackId: "main",
				elementId: "b",
				newStartTime: mediaTime({ ticks: 100 }),
			},
			{
				sourceTrackId: "overlay-1",
				targetTrackId: "overlay-1",
				elementId: "d",
				newStartTime: mediaTime({ ticks: 50 }),
			},
		]);
	});

	test("contributes nothing for a track with no elements", () => {
		const tracks: SceneTracks = {
			main: videoTrack({
				id: "main",
				elements: [
					buildVideoElement({ id: "a", startTime: 0, duration: 100 }),
					buildVideoElement({ id: "b", startTime: 200, duration: 100 }),
				],
			}),
			overlay: [overlayTrack({ id: "overlay-1", elements: [] })],
			audio: [audioTrack({ id: "audio-1", elements: [] })],
		};

		expect(planCloseGapsAllTracks({ tracks })).toEqual([
			{
				sourceTrackId: "main",
				targetTrackId: "main",
				elementId: "b",
				newStartTime: mediaTime({ ticks: 100 }),
			},
		]);

		expect(
			planCloseGapsAllTracks({
				tracks: {
					main: videoTrack({ id: "main", elements: [] }),
					overlay: [],
					audio: [],
				},
			}),
		).toEqual([]);
	});
});
