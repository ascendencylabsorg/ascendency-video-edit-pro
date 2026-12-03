import { describe, expect, test } from "bun:test";
import { scheduleClipGainAutomation } from "@/core/managers/audio-playback-sources";
import { stageAudioFades, stageDuckMusic } from "../audio-staging";
import { duckMusicSchema } from "../audio-operation";
import { stageMovesAndCuts } from "../move-staging";
import { stageCut } from "../cut-staging";
import { validateProtection } from "../validate";
import { buildAudioGainAutomation, resolveEffectiveAudioGain } from "@/timeline/audio-state";
import { createTimelineAudioBuffer } from "@/media/audio";
import type { AudioElement, SceneTracks } from "@/timeline/types";
import { mediaTimeFromSeconds } from "@/wasm";

const time = (seconds: number) => mediaTimeFromSeconds({ seconds });
function music(): AudioElement {
	return { id: "music", name: "Music", type: "audio", sourceType: "library", sourceUrl: "/music.mp3", startTime: time(0), duration: time(10), trimStart: time(0), trimEnd: time(0), sourceDuration: time(10), params: { volume: -6, muted: false } };
}
function tracks({ element = music() }: { element?: AudioElement } = {}): SceneTracks {
	return { main: { id: "main", type: "video", name: "Video", muted: false, hidden: false, elements: [] }, overlay: [], audio: [{ id: "audio", type: "audio", name: "Audio", muted: false, elements: [element] }] };
}
const operation = duckMusicSchema.parse({ kind: "duck_music", target: { trackId: "audio", elementId: "music" }, underSpeech: true, reductionDb: 12, attackSeconds: 0.2, releaseSeconds: 0.5, speechSpans: [{ start: 2, end: 4 }, { start: 3, end: 5 }] });

describe("audio staging and real mixer", () => {
	test("composes fades with existing dB and keeps input immutable", () => {
		const original = music();
		const faded = stageAudioFades({ element: original, fadeInSeconds: 1, fadeOutSeconds: 1 });
		expect(original.animations).toBeUndefined();
		expect(resolveEffectiveAudioGain({ element: faded, localTime: 0 })).toBeCloseTo(0.001, 6);
		expect(resolveEffectiveAudioGain({ element: faded, localTime: 0.5 })).toBeCloseTo(10 ** (-6 / 20) * 0.5, 5);
		expect(resolveEffectiveAudioGain({ element: faded, localTime: 5 })).toBeCloseTo(10 ** (-6 / 20), 5);
		expect(resolveEffectiveAudioGain({ element: faded, localTime: 9.5 })).toBeCloseTo(10 ** (-6 / 20) * 0.5, 5);
	});
	test("ducks merged speech spans and restores the bed after release", () => {
		const element = stageDuckMusic({ element: music(), operation });
		for (const localTime of [2, 3, 4, 5]) expect(resolveEffectiveAudioGain({ element, localTime })).toBeCloseTo(10 ** (-18 / 20), 6);
		expect(resolveEffectiveAudioGain({ element, localTime: 1.9 })).toBeCloseTo(10 ** (-12 / 20), 6);
		expect(resolveEffectiveAudioGain({ element, localTime: 5.5 })).toBeCloseTo(10 ** (-6 / 20), 6);
		expect(stageDuckMusic({ element: music(), operation })).toEqual(element);
	});
	test("uses absolute timeline speech and preserves insertion fades", () => {
		const element = stageAudioFades({ element: { ...music(), startTime: time(2) }, fadeOutSeconds: 1 });
		const ducked = stageDuckMusic({ element, operation });
		expect(resolveEffectiveAudioGain({ element: ducked, localTime: 0 })).toBeCloseTo(10 ** (-18 / 20), 6);
		expect(resolveEffectiveAudioGain({ element: ducked, localTime: 9.5 })).toBeCloseTo(10 ** (-6 / 20) * 0.5, 5);
	});
	test("cut produces a true overlapping source tail without extending duration", () => {
		const original = tracks();
		const cut = { start: time(3), end: time(5), audioCrossfadeSeconds: 0.03 };
		const result = stageCut({ tracks: original, cut });
		const [left, right] = result.audio[0].elements;
		const tail = result.audio[1].elements[0];
		expect(left.duration).toBe(time(3));
		expect(right.startTime).toBe(time(3));
		expect(right.trimStart).toBe(time(5));
		expect(tail.startTime).toBe(time(3));
		expect(tail.duration).toBe(time(0.03));
		expect(tail.trimStart).toBe(time(3));
		const sum = resolveEffectiveAudioGain({ element: tail, localTime: 0.015 }) + resolveEffectiveAudioGain({ element: right, localTime: 0.015 });
		expect(sum).toBeCloseTo(10 ** (-6 / 20), 4);
		expect(stageCut({ tracks: original, cut })).toEqual(result);
		expect(original.audio).toHaveLength(1);
	});
	test("cut after a move crossfades the newly adjacent pieces in playback order", () => {
		const result = stageMovesAndCuts({ tracks: tracks(), operations: [
			{ kind: "move_range", startSeconds: 3, endSeconds: 7, toSeconds: 0 },
			{ kind: "cut_range", startSeconds: 2, endSeconds: 4 },
		] });
		expect(result.audio[1].elements[0].startTime).toBe(time(5));
		expect(result.audio[1].elements[0].trimStart).toBe(time(2));
	});
	test("crossfades from several cuts share one track instead of one track per cut", () => {
		const first = stageCut({ tracks: tracks(), cut: { start: time(3), end: time(5), audioCrossfadeSeconds: 0.03 } });
		const second = stageCut({ tracks: first, cut: { start: time(5), end: time(6), audioCrossfadeSeconds: 0.03 } });
		const crossfades = second.audio.filter((track) => track.name === "Cut crossfades");
		expect(crossfades).toHaveLength(1);
		expect(crossfades[0].elements.map((element) => element.startTime)).toEqual([time(3), time(5)]);
	});
	test("zero crossfade leaves no audio tail", () => {
		const result = stageCut({ tracks: tracks(), cut: { start: time(3), end: time(5), audioCrossfadeSeconds: 0 } });
		expect(result.audio).toHaveLength(1);
		expect(result.audio[0].elements.every((element) => element.animations === undefined)).toBe(true);
	});
	test("rejects unbounded ducking and missing transcript evidence", () => {
		expect(duckMusicSchema.safeParse({ ...operation, reductionDb: 19 }).success).toBe(false);
		expect(duckMusicSchema.safeParse({ ...operation, speechSpans: [] }).success).toBe(false);
		expect(duckMusicSchema.safeParse({ ...operation, speechSpans: [{ start: 3, end: 2 }] }).success).toBe(false);
	});
	test("audio-only locks block ducking and visual-only locks do not", () => {
		const element: AudioElement = { ...music(), protection: { setBy: "human", setAt: "2026-12-03", locks: { audio: true, visual: false, media: false, words: false, timing: false } } };
		const before = tracks({ element });
		const after = tracks({ element: stageDuckMusic({ element, operation }) });
		expect(validateProtection({ before, after }).some((issue) => issue.code === "protection_violation")).toBe(true);
		const visual: AudioElement = { ...element, protection: { ...element.protection!, locks: { audio: false, visual: true, media: false, words: false, timing: false } } };
		expect(validateProtection({ before: tracks({ element: visual }), after: tracks({ element: stageDuckMusic({ element: visual, operation }) }) })).toEqual([]);
	});
	test("preview gain automation includes exact short fade keys", () => {
		const element = stageAudioFades({ element: music(), fadeInSeconds: 0.03 });
		const points = buildAudioGainAutomation({ element, fromLocalTime: 0, toLocalTime: 0.03 });
		expect(points.find((point) => point.localTime === 0.015)?.gain).toBeCloseTo(10 ** (-6 / 20) * 0.5, 5);
	});
	test("prepared playback schedules the fade on the real gain automation path", () => {
		const element = stageAudioFades({ element: music(), fadeInSeconds: 0.03 });
		const ramps: Array<{ value: number; time: number }> = [];
		const gain = {
			cancelScheduledValues: () => gain,
			setValueAtTime: () => gain,
			// Native AudioParam API uses positional values.
			// eslint-disable-next-line opencut/prefer-object-params
			linearRampToValueAtTime: (value: number, time: number) => { ramps.push({ value, time }); return gain; },
		};
		scheduleClipGainAutomation({ audioContext: { currentTime: 0 }, clipGain: { gain }, startTimestamp: 1, startLocalTime: 0,
			clip: { id: "music", sourceKey: "music", file: new File([], "music.mp3"), timelineElement: element, startTime: 0, duration: 0.03, trimStart: 0, trimEnd: 0, volume: 0.001, muted: false } });
		expect(ramps.find((point) => point.time === 1.015)?.value).toBeCloseTo(10 ** (-6 / 20) * 0.5, 5);
		expect(ramps.at(-1)?.value).toBeCloseTo(10 ** (-6 / 20), 5);
	});
	test("the export sample mixer applies duck keyframes to decoded PCM", async () => {
		const sampleRate = 100;
		// The injected test double implements the native AudioContext.createBuffer positional API.
		// eslint-disable-next-line opencut/prefer-object-params
		const createBuffer = (channels: number, length: number, rate: number): AudioBuffer => {
			const data = Array.from({ length: channels }, () => new Float32Array(length));
			// Only the PCM buffer methods read by the real mixer are needed by this test double.
			// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
			return { sampleRate: rate, length, numberOfChannels: channels, duration: length / rate, getChannelData: (channel: number) => data[channel] } as AudioBuffer;
		};
		const buffer = createBuffer(1, 1000, sampleRate);
		buffer.getChannelData(0).fill(0.25);
		const element = stageDuckMusic({ element: { ...music(), buffer }, operation });
		// Injection avoids requiring a browser device; the actual mixer remains under test.
		// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
		const audioContext = { createBuffer } as AudioContext;
		const output = await createTimelineAudioBuffer({ tracks: tracks({ element }), mediaAssets: [], duration: time(10), sampleRate, audioContext });
		expect(output?.getChannelData(0)[100]).toBeCloseTo(0.25 * 10 ** (-6 / 20), 6);
		expect(output?.getChannelData(0)[300]).toBeCloseTo(0.25 * 10 ** (-18 / 20), 6);
		expect(output?.getChannelData(0)[600]).toBeCloseTo(0.25 * 10 ** (-6 / 20), 6);
		const cut = stageCut({ tracks: tracks({ element: { ...music(), buffer } }), cut: { start: time(3), end: time(5), audioCrossfadeSeconds: 0.03 } });
		const joined = await createTimelineAudioBuffer({ tracks: cut, mediaAssets: [], duration: time(8), sampleRate, audioContext });
		for (const sample of [299, 300, 301, 302, 303, 304]) {
			expect(joined?.getChannelData(0)[sample]).toBeCloseTo(0.25 * 10 ** (-6 / 20), 3);
		}
	});
});
