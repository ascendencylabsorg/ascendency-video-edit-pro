import { afterEach, expect, test, spyOn } from "bun:test";
import { getElementKeyframes } from "@/animation/keyframe-query";
import { UpsertKeyframeCommand } from "@/commands/timeline/element/keyframes";
import { ApplyAudioFadeCommand } from "@/commands/timeline/element";
import { EditorCore } from "@/core";
import {
	fakeEditor,
	sampleTracks,
	videoClip,
} from "@/editing/__tests__/fixtures";
import type { SceneTracks } from "@/timeline";
import { mediaTime, TICKS_PER_SECOND } from "@/wasm";

type Mounted = ReturnType<typeof fakeEditor>;

const spies: { mockRestore: () => void }[] = [];

afterEach(() => {
	for (const spy of spies.splice(0)) spy.mockRestore();
});

function mount({ tracks }: { tracks: SceneTracks }): Mounted {
	const fake = fakeEditor({ tracks });
	spies.push(spyOn(EditorCore, "getInstance").mockReturnValue(fake.editor));
	return fake;
}

/** Ten-second video clip with an audio-capable volume param. */
function fadeTracks({
	volume = -3,
	duration = 10,
}: {
	volume?: number;
	duration?: number;
} = {}): SceneTracks {
	const tracks = sampleTracks();
	tracks.main.elements = [
		{
			...videoClip({ id: "music", start: 0, duration, name: "Music" }),
			params: { opacity: 1, volume },
		},
	];
	return tracks;
}

function musicElement({ editor }: { editor: Mounted["editor"] }) {
	const element = editor.scenes
		.getActiveScene()
		.tracks.main.elements.find((candidate) => candidate.id === "music");
	if (!element) throw new Error("music element not found");
	return element;
}

function volumeKeyframes({ editor }: { editor: Mounted["editor"] }) {
	return getElementKeyframes({
		animations: musicElement({ editor }).animations,
	})
		.filter((keyframe) => keyframe.propertyPath === "volume")
		.sort((left, right) => left.time - right.time);
}

test("writes a linear fade in offset by the base volume", () => {
	const { editor } = mount({ tracks: fadeTracks() });

	new ApplyAudioFadeCommand({
		trackId: "main",
		elementId: "music",
		inSeconds: 1,
		outSeconds: 0,
		shape: "linear",
	}).execute();

	const keyframes = volumeKeyframes({ editor });
	expect(keyframes.map((keyframe) => Number(keyframe.time))).toEqual(
		Array.from({ length: 21 }, (_, index) =>
			Math.round(index * 0.05 * TICKS_PER_SECOND),
		),
	);
	expect(keyframes[0]?.value).toBe(-60);
	expect(
		keyframes.find((keyframe) => Number(keyframe.time) === 120_000)?.value,
	).toBe(-3);
	expect(keyframes.every((keyframe) => keyframe.interpolation === "linear")).toBe(
		true,
	);
});

test("keeps ducking keyframes in the flat middle and replaces ones inside the fade", () => {
	const { editor } = mount({ tracks: fadeTracks() });

	new UpsertKeyframeCommand({
		trackId: "main",
		elementId: "music",
		propertyPath: "volume",
		time: mediaTime({ ticks: 5 * TICKS_PER_SECOND }),
		value: -15,
		interpolation: "linear",
	}).execute();
	new UpsertKeyframeCommand({
		trackId: "main",
		elementId: "music",
		propertyPath: "volume",
		time: mediaTime({ ticks: 0.5 * TICKS_PER_SECOND }),
		value: -15,
		interpolation: "linear",
	}).execute();

	new ApplyAudioFadeCommand({
		trackId: "main",
		elementId: "music",
		inSeconds: 1,
		outSeconds: 0,
		shape: "linear",
	}).execute();

	const keyframes = volumeKeyframes({ editor });
	const duck = keyframes.find(
		(keyframe) => Number(keyframe.time) === 5 * TICKS_PER_SECOND,
	);
	expect(duck?.value).toBe(-15);
	// The old keyframe at 0.5 s sat inside the fade, so the fade's own point wins.
	expect(
		keyframes.find(
			(keyframe) => Number(keyframe.time) === 0.5 * TICKS_PER_SECOND,
		)?.value,
	).toBe(-9.02);
});

test("keeps a keyframe in the flat middle when fading out too", () => {
	const { editor } = mount({ tracks: fadeTracks() });

	new UpsertKeyframeCommand({
		trackId: "main",
		elementId: "music",
		propertyPath: "volume",
		time: mediaTime({ ticks: 5 * TICKS_PER_SECOND }),
		value: -15,
		interpolation: "linear",
	}).execute();

	new ApplyAudioFadeCommand({
		trackId: "main",
		elementId: "music",
		inSeconds: 1,
		outSeconds: 1,
		shape: "linear",
	}).execute();

	const keyframes = volumeKeyframes({ editor });
	expect(
		keyframes.find(
			(keyframe) => Number(keyframe.time) === 5 * TICKS_PER_SECOND,
		)?.value,
	).toBe(-15);
	expect(keyframes[keyframes.length - 1]?.value).toBe(-60);
});

test("clamps the faded level to the minimum gain", () => {
	const { editor } = mount({ tracks: fadeTracks({ volume: -55 }) });

	new ApplyAudioFadeCommand({
		trackId: "main",
		elementId: "music",
		inSeconds: 1,
		outSeconds: 0,
		shape: "linear",
	}).execute();

	expect(volumeKeyframes({ editor })[0]?.value).toBe(-60);
});

test("undo restores the exact original tracks", () => {
	const { editor, state } = mount({ tracks: fadeTracks() });
	const original = structuredClone(state.tracks);
	const command = new ApplyAudioFadeCommand({
		trackId: "main",
		elementId: "music",
		inSeconds: 1,
		outSeconds: 1,
		shape: "equal-power",
	});

	command.execute();
	expect(volumeKeyframes({ editor }).length).toBeGreaterThan(1);

	command.undo();
	expect(state.tracks).toEqual(original);
});

test("leaves tracks untouched for an unknown element", () => {
	const tracks = fadeTracks();
	const { state } = mount({ tracks });
	const before = structuredClone(state.tracks);

	new ApplyAudioFadeCommand({
		trackId: "main",
		elementId: "missing",
		inSeconds: 1,
		outSeconds: 1,
		shape: "linear",
	}).execute();

	expect(state.tracks).toEqual(before);
});
