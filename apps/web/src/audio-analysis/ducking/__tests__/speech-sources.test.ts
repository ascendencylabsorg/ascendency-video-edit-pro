import { describe, expect, test } from "bun:test";
import type { MediaTime } from "@/wasm";
import type {
	AudioElement,
	AudioTrack,
	SceneTracks,
	VideoElement,
	VideoTrack,
} from "@/timeline";
import { clipTimingOf, speechCandidates } from "../speech-sources";
import { planDuckingFromClips, type SpeechSource } from "../from-clips";

const s = 120_000;

// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- MediaTime is a plain number at runtime.
const mt = (value: number): MediaTime => value as MediaTime;

const musicClip = ({
	id,
	startSeconds,
	durationSeconds,
}: {
	id: string;
	startSeconds: number;
	durationSeconds: number;
}): AudioElement => ({
	id,
	name: id,
	type: "audio",
	sourceType: "upload",
	mediaId: `media-${id}`,
	startTime: mt(startSeconds * s),
	duration: mt(durationSeconds * s),
	trimStart: mt(0),
	trimEnd: mt(0),
	params: {},
});

const voiceClip = ({
	id,
	startSeconds,
	durationSeconds,
	muted = false,
}: {
	id: string;
	startSeconds: number;
	durationSeconds: number;
	muted?: boolean;
}): VideoElement => ({
	id,
	name: id,
	type: "video",
	mediaId: `media-${id}`,
	startTime: mt(startSeconds * s),
	duration: mt(durationSeconds * s),
	trimStart: mt(0),
	trimEnd: mt(0),
	params: muted ? { muted: true } : {},
});

const mainTrack = ({ elements }: { elements: VideoElement[] }): VideoTrack => ({
	id: "main-track",
	name: "Main",
	type: "video",
	elements,
	muted: false,
	hidden: false,
});

const musicTrack = ({
	elements,
	muted = false,
}: {
	elements: AudioElement[];
	muted?: boolean;
}): AudioTrack => ({
	id: "music-track",
	name: "Music",
	type: "audio",
	elements,
	muted,
});

const sceneWith = ({
	main = [],
	music,
}: {
	main?: VideoElement[];
	music: AudioElement[];
}): SceneTracks => ({
	overlay: [],
	main: mainTrack({ elements: main }),
	audio: [musicTrack({ elements: music })],
});

const music20s = musicClip({
	id: "music",
	startSeconds: 0,
	durationSeconds: 20,
});

describe("speechCandidates", () => {
	test("finds a clip that plays under the music", () => {
		const result = speechCandidates({
			tracks: sceneWith({
				main: [
					voiceClip({ id: "voice", startSeconds: 5, durationSeconds: 10 }),
				],
				music: [music20s],
			}),
			musicTrackId: "music-track",
			musicElementId: "music",
		});

		expect(result.map((candidate) => candidate.element.id)).toEqual(["voice"]);
		expect(result[0]?.trackId).toBe("main-track");
	});

	test("excludes a clip that starts after the music ends", () => {
		const result = speechCandidates({
			tracks: sceneWith({
				main: [
					voiceClip({ id: "later", startSeconds: 25, durationSeconds: 5 }),
				],
				music: [music20s],
			}),
			musicTrackId: "music-track",
			musicElementId: "music",
		});

		expect(result).toEqual([]);
	});

	test("excludes the music clip itself", () => {
		const result = speechCandidates({
			tracks: sceneWith({ music: [music20s] }),
			musicTrackId: "music-track",
			musicElementId: "music",
		});

		expect(result).toEqual([]);
	});

	test("excludes a muted clip", () => {
		const result = speechCandidates({
			tracks: sceneWith({
				main: [
					voiceClip({
						id: "muted",
						startSeconds: 5,
						durationSeconds: 10,
						muted: true,
					}),
				],
				music: [music20s],
			}),
			musicTrackId: "music-track",
			musicElementId: "music",
		});

		expect(result).toEqual([]);
	});

	test("excludes every clip on a muted track", () => {
		const secondMusic = musicClip({
			id: "second",
			startSeconds: 5,
			durationSeconds: 10,
		});
		const tracks: SceneTracks = {
			overlay: [],
			main: mainTrack({ elements: [] }),
			audio: [musicTrack({ elements: [music20s, secondMusic], muted: true })],
		};

		const result = speechCandidates({
			tracks,
			musicTrackId: "music-track",
			musicElementId: "music",
		});

		expect(result).toEqual([]);
	});

	test("sorts candidates by start time", () => {
		const result = speechCandidates({
			tracks: sceneWith({
				main: [
					voiceClip({ id: "late", startSeconds: 12, durationSeconds: 5 }),
					voiceClip({ id: "early", startSeconds: 2, durationSeconds: 5 }),
				],
				music: [music20s],
			}),
			musicTrackId: "music-track",
			musicElementId: "music",
		});

		expect(result.map((candidate) => candidate.element.id)).toEqual([
			"early",
			"late",
		]);
	});

	test("returns nothing when the music clip is not in the scene", () => {
		const result = speechCandidates({
			tracks: sceneWith({
				main: [
					voiceClip({ id: "voice", startSeconds: 5, durationSeconds: 10 }),
				],
				music: [music20s],
			}),
			musicTrackId: "music-track",
			musicElementId: "missing",
		});

		expect(result).toEqual([]);
	});
});

describe("clipTimingOf", () => {
	test("copies the clip's ticks", () => {
		const element = voiceClip({
			id: "voice",
			startSeconds: 5,
			durationSeconds: 10,
		});

		expect(clipTimingOf({ element })).toEqual({
			startTime: 5 * s,
			duration: 10 * s,
			trimStart: 0,
			rate: undefined,
		});
	});

	test("carries the retime rate", () => {
		const element: VideoElement = {
			...voiceClip({ id: "voice", startSeconds: 5, durationSeconds: 10 }),
			retime: { rate: 2 },
		};

		expect(clipTimingOf({ element })).toEqual({
			startTime: 5 * s,
			duration: 10 * s,
			trimStart: 0,
			rate: 2,
		});
	});

	test("an absent rate plans the same as rate 1", () => {
		const music = clipTimingOf({ element: music20s });
		const voice = clipTimingOf({
			element: voiceClip({ id: "voice", startSeconds: 5, durationSeconds: 10 }),
		});
		const sources = (clip: typeof voice): SpeechSource[] => [
			{ clip, active: [{ start: 1, end: 3 }] },
		];

		expect(planDuckingFromClips({ music, sources: sources(voice) })).toEqual(
			planDuckingFromClips({
				music,
				sources: sources({ ...voice, rate: 1 }),
			}),
		);
	});
});
