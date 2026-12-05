import { afterEach, expect, test, spyOn } from "bun:test";
import { getElementKeyframes } from "@/animation/keyframe-query";
import { UpsertKeyframeCommand } from "@/commands/timeline/element/keyframes";
import { ApplyDuckingCommand } from "@/commands/timeline/element";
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
function duckingTracks({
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

const duckingPoints = [
	{ time: 0, gainDb: 0 },
	{ time: 1.75, gainDb: 0 },
	{ time: 2, gainDb: -12 },
	{ time: 4.3, gainDb: -12 },
	{ time: 4.9, gainDb: 0 },
	{ time: 10, gainDb: 0 },
];

test("writes every plan point as a linear volume keyframe offset by the base volume", () => {
	const { editor } = mount({ tracks: duckingTracks() });

	new ApplyDuckingCommand({
		trackId: "main",
		elementId: "music",
		points: duckingPoints,
	}).execute();

	const keyframes = volumeKeyframes({ editor });
	expect(keyframes.map((keyframe) => Number(keyframe.time))).toEqual([
		0, 210_000, 240_000, 516_000, 588_000, 1_200_000,
	]);
	expect(keyframes.map((keyframe) => keyframe.value)).toEqual([
		-3, -3, -15, -15, -3, -3,
	]);
	expect(keyframes.map((keyframe) => keyframe.interpolation)).toEqual([
		"linear",
		"linear",
		"linear",
		"linear",
		"linear",
		"linear",
	]);
});

test("replaces existing volume keyframes instead of composing with them", () => {
	const { editor } = mount({ tracks: duckingTracks() });

	new UpsertKeyframeCommand({
		trackId: "main",
		elementId: "music",
		propertyPath: "volume",
		time: mediaTime({ ticks: 5 * TICKS_PER_SECOND }),
		value: 6,
		interpolation: "linear",
	}).execute();
	expect(
		volumeKeyframes({ editor }).some((keyframe) => keyframe.time === 600_000),
	).toBe(true);

	new ApplyDuckingCommand({
		trackId: "main",
		elementId: "music",
		points: duckingPoints,
	}).execute();

	const keyframes = volumeKeyframes({ editor });
	expect(keyframes.map((keyframe) => Number(keyframe.time))).toEqual([
		0, 210_000, 240_000, 516_000, 588_000, 1_200_000,
	]);
	expect(keyframes.some((keyframe) => keyframe.time === 600_000)).toBe(false);
});

test("clamps a quiet base and a deep duck to the minimum gain", () => {
	const { editor } = mount({ tracks: duckingTracks({ volume: -55 }) });

	new ApplyDuckingCommand({
		trackId: "main",
		elementId: "music",
		points: [{ time: 0, gainDb: -12 }],
	}).execute();

	expect(volumeKeyframes({ editor }).map((keyframe) => keyframe.value)).toEqual(
		[-60],
	);
});

test("clamps a point past the clip end to the element duration", () => {
	const { editor } = mount({ tracks: duckingTracks() });

	new ApplyDuckingCommand({
		trackId: "main",
		elementId: "music",
		points: [{ time: 12, gainDb: 0 }],
	}).execute();

	expect(
		volumeKeyframes({ editor }).map((keyframe) => Number(keyframe.time)),
	).toEqual([1_200_000]);
});

test("undo restores the exact original tracks and redo reapplies the same keyframes", () => {
	const { editor, state } = mount({ tracks: duckingTracks() });
	const original = structuredClone(state.tracks);
	const command = new ApplyDuckingCommand({
		trackId: "main",
		elementId: "music",
		points: duckingPoints,
	});

	command.execute();
	const applied = volumeKeyframes({ editor }).map(
		({ time, value, interpolation }) => ({ time, value, interpolation }),
	);

	command.undo();
	expect(state.tracks).toEqual(original);

	command.redo();
	const redone = volumeKeyframes({ editor }).map(
		({ time, value, interpolation }) => ({ time, value, interpolation }),
	);
	expect(redone).toEqual(applied);
});

test("leaves tracks untouched for an unknown element and never mutates the input points", () => {
	const tracks = duckingTracks();
	const { editor, state } = mount({ tracks });
	const before = structuredClone(state.tracks);
	const points = [
		{ time: 4.9, gainDb: 0 },
		{ time: 0, gainDb: 0 },
		{ time: 2, gainDb: -12 },
	];
	const pointsSnapshot = structuredClone(points);

	new ApplyDuckingCommand({
		trackId: "main",
		elementId: "missing",
		points,
	}).execute();
	expect(state.tracks).toEqual(before);

	new ApplyDuckingCommand({
		trackId: "main",
		elementId: "music",
		points,
	}).execute();
	expect(points).toEqual(pointsSnapshot);
	expect(volumeKeyframes({ editor })).toHaveLength(3);
});
