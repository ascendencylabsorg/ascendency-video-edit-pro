import { describe, expect, test } from "bun:test";
import type { ClipTiming, SpeechSource } from "../from-clips";
import { planDuckingFromClips, speechOnMusicTimeline } from "../from-clips";
import { planDucking } from "../plan-ducking";

const s = 120_000;

const clip = ({
	startTime,
	duration,
	trimStart = 0,
	rate,
}: {
	startTime: number;
	duration: number;
	trimStart?: number;
	rate?: number;
}): ClipTiming => ({ startTime, duration, trimStart, rate });

const source = ({
	clip: timing,
	active,
}: {
	clip: ClipTiming;
	active: [number, number][];
}): SpeechSource => ({
	clip: timing,
	active: active.map(([start, end]) => ({ start, end })),
});

const music20s = clip({ startTime: 0, duration: 20 * s });

describe("speechOnMusicTimeline", () => {
	test("maps a voice clip onto the music clip's timeline", () => {
		const voice = clip({ startTime: 5 * s, duration: 10 * s });

		expect(
			speechOnMusicTimeline({
				music: music20s,
				sources: [source({ clip: voice, active: [[1, 3]] })],
			}),
		).toEqual([{ start: 6, end: 8 }]);
	});

	test("drops the part of a range trimmed off the start of the clip", () => {
		const voice = clip({
			startTime: 5 * s,
			duration: 10 * s,
			trimStart: 2 * s,
		});

		expect(
			speechOnMusicTimeline({
				music: music20s,
				sources: [source({ clip: voice, active: [[1, 3]] })],
			}),
		).toEqual([{ start: 5, end: 6 }]);
	});

	test("accounts for the clip's playback rate", () => {
		const voice = clip({ startTime: 5 * s, duration: 10 * s, rate: 2 });

		expect(
			speechOnMusicTimeline({
				music: music20s,
				sources: [source({ clip: voice, active: [[2, 4]] })],
			}),
		).toEqual([{ start: 6, end: 7 }]);
	});

	test("is relative to a music clip that starts later", () => {
		const music = clip({ startTime: 4 * s, duration: 20 * s });
		const voice = clip({ startTime: 5 * s, duration: 10 * s });

		expect(
			speechOnMusicTimeline({
				music,
				sources: [source({ clip: voice, active: [[1, 3]] })],
			}),
		).toEqual([{ start: 2, end: 4 }]);
	});

	test("drops speech outside the music clip and clamps speech that straddles it", () => {
		const music = clip({ startTime: 4 * s, duration: 20 * s });
		const before = clip({ startTime: 0, duration: 3 * s });
		const after = clip({ startTime: 25 * s, duration: 3 * s });
		const across = clip({ startTime: 3 * s, duration: 10 * s });

		expect(
			speechOnMusicTimeline({
				music,
				sources: [
					source({ clip: before, active: [[1, 2]] }),
					source({ clip: after, active: [[0, 1]] }),
				],
			}),
		).toEqual([]);

		expect(
			speechOnMusicTimeline({
				music,
				sources: [source({ clip: across, active: [[1, 3]] })],
			}),
		).toEqual([{ start: 0, end: 2 }]);
	});

	test("merges overlapping and touching ranges into one", () => {
		const first = clip({ startTime: 0, duration: 20 * s });
		const overlapping = clip({ startTime: 4 * s, duration: 10 * s });
		const touching = clip({ startTime: 6 * s, duration: 10 * s });

		expect(
			speechOnMusicTimeline({
				music: music20s,
				sources: [
					source({ clip: first, active: [[6, 8]] }),
					source({ clip: overlapping, active: [[3, 5]] }),
				],
			}),
		).toEqual([{ start: 6, end: 9 }]);

		expect(
			speechOnMusicTimeline({
				music: music20s,
				sources: [
					source({ clip: first, active: [[6, 8]] }),
					source({ clip: touching, active: [[2, 3]] }),
				],
			}),
		).toEqual([{ start: 6, end: 9 }]);
	});

	test("rejects a non-positive rate", () => {
		const voice = clip({ startTime: 5 * s, duration: 10 * s, rate: 0 });

		expect(() =>
			speechOnMusicTimeline({
				music: music20s,
				sources: [source({ clip: voice, active: [[1, 2]] })],
			}),
		).toThrow(RangeError);
	});

	test("rejects a non-positive music duration", () => {
		expect(() =>
			speechOnMusicTimeline({
				music: clip({ startTime: 0, duration: 0 }),
				sources: [],
			}),
		).toThrow(RangeError);
	});

	test("leaves the inputs untouched", () => {
		const voice = clip({ startTime: 5 * s, duration: 10 * s });
		const sources = [
			source({
				clip: voice,
				active: [
					[3, 4],
					[1, 2],
				],
			}),
		];
		const snapshot = structuredClone({ music20s, sources });

		speechOnMusicTimeline({ music: music20s, sources });

		expect({ music20s, sources }).toEqual(snapshot);
	});
});

describe("planDuckingFromClips", () => {
	test("matches planDucking on the mapped speech ranges", () => {
		const voice = clip({ startTime: 5 * s, duration: 10 * s });
		const result = planDuckingFromClips({
			music: music20s,
			sources: [source({ clip: voice, active: [[1, 3]] })],
		});

		expect(result).toEqual(
			planDucking({ speech: [{ start: 6, end: 8 }], duration: 20 }),
		);
	});

	test("passes the options through", () => {
		const voice = clip({ startTime: 5 * s, duration: 10 * s });

		expect(
			planDuckingFromClips({
				music: music20s,
				sources: [source({ clip: voice, active: [[1, 3]] })],
				options: { depthDb: -18 },
			}),
		).toEqual(
			planDucking({
				speech: [{ start: 6, end: 8 }],
				duration: 20,
				options: { depthDb: -18 },
			}),
		);
	});
});
