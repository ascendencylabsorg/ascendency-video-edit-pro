import { describe, expect, test } from "bun:test";
import type { ScalarAnimationChannel } from "@/animation/types";
import type { AudioClipSource } from "@/media/audio";
import type { ParamValues } from "@/params";
import type { RetimeConfig, UploadAudioElement } from "@/timeline";
import { mediaTime } from "@/wasm";
import { needsPreparedClipBuffer } from "../audio-manager";
import { preparedClipCacheKey } from "../audio-playback-sources";

function buildAudioElement({
	params = {},
	animations,
	overrides = {},
}: {
	params?: ParamValues;
	animations?: UploadAudioElement["animations"];
	overrides?: Partial<UploadAudioElement>;
}): UploadAudioElement {
	return {
		id: "element-1",
		type: "audio",
		name: "a.wav",
		sourceType: "upload",
		mediaId: "media-1",
		startTime: mediaTime({ ticks: 0 }),
		duration: mediaTime({ ticks: 96_000 }),
		trimStart: mediaTime({ ticks: 0 }),
		trimEnd: mediaTime({ ticks: 0 }),
		params: { volume: 0, muted: false, ...params },
		animations,
		...overrides,
	};
}

function buildClip({
	params = {},
	animations,
	retime,
}: {
	params?: ParamValues;
	animations?: UploadAudioElement["animations"];
	retime?: RetimeConfig;
} = {}): AudioClipSource {
	return {
		timelineElement: buildAudioElement({ params, animations }),
		id: "clip-1",
		sourceKey: "media-1",
		file: new File([], "a.wav"),
		startTime: 0,
		duration: 2,
		trimStart: 0,
		trimEnd: 2,
		volume: 1,
		muted: false,
		retime,
	};
}

function volumeAt({ value }: { value: number }): ScalarAnimationChannel {
	return {
		keys: [
			{
				id: `key-${value}`,
				time: mediaTime({ ticks: 0 }),
				value,
				segmentToNext: "linear",
				tangentMode: "flat",
			},
		],
	};
}

describe("preparedClipCacheKey", () => {
	test("differs when reduceNoise is switched on", () => {
		const quiet = preparedClipCacheKey({ clip: buildClip() });
		const denoised = preparedClipCacheKey({
			clip: buildClip({ params: { reduceNoise: true } }),
		});

		expect(denoised).not.toBe(quiet);
	});

	test("differs when the voice preset changes", () => {
		const plain = preparedClipCacheKey({ clip: buildClip() });
		const deep = preparedClipCacheKey({
			clip: buildClip({ params: { voice: "deep" } }),
		});

		expect(deep).not.toBe(plain);
	});

	test("matches for two clips equal in every field", () => {
		expect(preparedClipCacheKey({ clip: buildClip() })).toBe(
			preparedClipCacheKey({ clip: buildClip() }),
		);
	});
});

describe("needsPreparedClipBuffer", () => {
	test("a plain clip keeps streaming chunk by chunk", () => {
		expect(
			needsPreparedClipBuffer({ clip: buildClip(), hasCurveRetime: false }),
		).toBe(false);
	});

	test("reduceNoise sends the clip down the prepared path", () => {
		expect(
			needsPreparedClipBuffer({
				clip: buildClip({ params: { reduceNoise: true } }),
				hasCurveRetime: false,
			}),
		).toBe(true);
	});

	test("animated volume still needs a prepared buffer", () => {
		expect(
			needsPreparedClipBuffer({
				clip: buildClip({ animations: { volume: volumeAt({ value: 0 }) } }),
				hasCurveRetime: false,
			}),
		).toBe(true);
	});

	test("pitch-preserving retime still needs a prepared buffer", () => {
		expect(
			needsPreparedClipBuffer({
				clip: buildClip({ retime: { rate: 0.5, maintainPitch: true } }),
				hasCurveRetime: false,
			}),
		).toBe(true);
	});

	test("a usable retime curve still needs a prepared buffer", () => {
		expect(
			needsPreparedClipBuffer({ clip: buildClip(), hasCurveRetime: true }),
		).toBe(true);
	});
});
