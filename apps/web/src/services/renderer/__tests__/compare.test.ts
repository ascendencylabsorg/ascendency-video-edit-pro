import { describe, expect, test } from "bun:test";
import type { Effect } from "@/effects/types";
import type {
	AudioElement,
	EffectElement,
	SceneTracks,
	TextElement,
	VideoElement,
} from "@/timeline";
import { mediaTime } from "@/wasm";
import { tracksWithoutEffects } from "../compare";

const ZERO = mediaTime({ ticks: 0 });
const TEN_SECONDS = mediaTime({ ticks: 1_200_000 });

function buildEffect({ id }: { id: string }): Effect {
	return {
		id,
		type: "brightness",
		params: { intensity: 50 },
		enabled: true,
	};
}

function buildVideoElement({ effects }: { effects: Effect[] }): VideoElement {
	return {
		id: "video-1",
		name: "Video",
		type: "video",
		mediaId: "media-1",
		duration: TEN_SECONDS,
		startTime: ZERO,
		trimStart: ZERO,
		trimEnd: ZERO,
		params: {},
		effects,
	};
}

function buildTextElement(): TextElement {
	return {
		id: "text-1",
		name: "Title",
		type: "text",
		duration: TEN_SECONDS,
		startTime: ZERO,
		trimStart: ZERO,
		trimEnd: ZERO,
		params: {},
	};
}

function buildEffectClip(): EffectElement {
	return {
		id: "effect-clip-1",
		name: "Glitch",
		type: "effect",
		effectType: "glitch",
		duration: TEN_SECONDS,
		startTime: ZERO,
		trimStart: ZERO,
		trimEnd: ZERO,
		params: {},
	};
}

function buildAudioElement(): AudioElement {
	return {
		id: "audio-1",
		name: "Music",
		type: "audio",
		sourceType: "upload",
		mediaId: "media-2",
		duration: TEN_SECONDS,
		startTime: ZERO,
		trimStart: ZERO,
		trimEnd: ZERO,
		params: {},
	};
}

describe("tracksWithoutEffects", () => {
	test("drops effect clips and effect stacks without touching the other elements", () => {
		const video = buildVideoElement({ effects: [buildEffect({ id: "fx-1" })] });
		const text = buildTextElement();
		const audio = buildAudioElement();
		const effectClip = buildEffectClip();
		const scene: SceneTracks = {
			main: {
				id: "main",
				name: "Main",
				type: "video",
				elements: [video],
				muted: false,
				hidden: false,
			},
			overlay: [
				{
					id: "text-track",
					name: "Text",
					type: "text",
					elements: [text],
					hidden: false,
				},
				{
					id: "effect-track",
					name: "Effects",
					type: "effect",
					elements: [effectClip],
					hidden: false,
				},
			],
			audio: [
				{
					id: "audio-track",
					name: "Audio",
					type: "audio",
					elements: [audio],
					muted: false,
				},
			],
		};
		const snapshot = structuredClone(scene);

		const result = tracksWithoutEffects({ tracks: scene });

		expect(result.overlay.map((track) => track.id)).toEqual([
			"text-track",
			"effect-track",
		]);
		const [textTrack, effectTrack] = result.overlay;
		expect(effectTrack?.elements).toEqual([]);
		expect(textTrack?.elements).toHaveLength(1);

		const resultVideo = result.main.elements[0];
		expect(resultVideo?.id).toBe("video-1");
		expect(resultVideo?.effects).toEqual([]);
		expect(resultVideo).not.toBe(video);

		expect(textTrack?.elements[0]).toBe(text);
		expect(result.audio[0]?.elements[0]).toBe(audio);

		// The caller's scene is never mutated.
		expect(scene).toEqual(snapshot);
		expect(video.effects).toHaveLength(1);
	});

	test("an empty scene returns empty tracks", () => {
		const scene: SceneTracks = {
			main: {
				id: "main",
				name: "Main",
				type: "video",
				elements: [],
				muted: false,
				hidden: false,
			},
			overlay: [],
			audio: [],
		};

		const result = tracksWithoutEffects({ tracks: scene });

		expect(result.main.elements).toEqual([]);
		expect(result.overlay).toEqual([]);
		expect(result.audio).toEqual([]);
	});
});
