import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { getElementKeyframes } from "@/animation/keyframe-query";
import { ApplyKeyframeSeriesCommand } from "@/commands/timeline/element/keyframes";
import { EditorCore } from "@/core";
import {
	fakeEditor,
	sampleTracks,
	videoClip,
} from "@/editing/__tests__/fixtures";
import { removeStabilisation } from "@/stabilise/stabilise-clip";
import type { SceneTracks } from "@/timeline";
import { mediaTime, TICKS_PER_SECOND, type MediaTime } from "@/wasm";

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

function stabilisedTracks(): SceneTracks {
	const tracks = sampleTracks();
	tracks.main.elements = [videoClip({ id: "clip", start: 0, duration: 4 })];
	return tracks;
}

function elementOf({ editor }: { editor: Mounted["editor"] }) {
	const element = editor.scenes
		.getActiveScene()
		.tracks.main.elements.find((candidate) => candidate.id === "clip");
	if (!element) throw new Error("clip element not found");
	return element;
}

function ticksAt({ seconds }: { seconds: number }): MediaTime {
	return mediaTime({ ticks: Math.round(seconds * TICKS_PER_SECOND) });
}

/** Every key of one path, oldest first: `[seconds, value]` pairs. */
function keysOf({
	editor,
	propertyPath,
}: {
	editor: Mounted["editor"];
	propertyPath: string;
}): Array<[number, number]> {
	return getElementKeyframes({ animations: elementOf({ editor }).animations })
		.filter((keyframe) => keyframe.propertyPath === propertyPath)
		.map<[number, number]>((keyframe) => [
			Number(keyframe.time) / TICKS_PER_SECOND,
			Number(keyframe.value),
		])
		.sort((left, right) => left[0] - right[0]);
}

function seriesOf({ offset = 0 }: { offset?: number } = {}) {
	return [
		{
			propertyPath: "transform.positionX",
			keys: [0, 0.5, 1].map((seconds) => ({
				time: ticksAt({ seconds }),
				value: offset + seconds * 10,
			})),
		},
		{
			propertyPath: "transform.rotate",
			keys: [0, 0.5, 1].map((seconds) => ({
				time: ticksAt({ seconds }),
				value: offset,
			})),
		},
	];
}

describe("ApplyKeyframeSeriesCommand", () => {
	test("writes whole series as linear keys in one step", () => {
		const { editor } = mount({ tracks: stabilisedTracks() });

		new ApplyKeyframeSeriesCommand({
			trackId: "main",
			elementId: "clip",
			series: seriesOf(),
			clearPaths: [
				"transform.positionX",
				"transform.positionY",
				"transform.rotate",
			],
			from: ticksAt({ seconds: 0 }),
			to: ticksAt({ seconds: 4 }),
		}).execute();

		expect(keysOf({ editor, propertyPath: "transform.positionX" })).toEqual([
			[0, 0],
			[0.5, 5],
			[1, 10],
		]);
		expect(keysOf({ editor, propertyPath: "transform.rotate" })).toEqual([
			[0, 0],
			[0.5, 0],
			[1, 0],
		]);
	});

	test("replaces what a previous run wrote instead of stacking on top of it", () => {
		const { editor } = mount({ tracks: stabilisedTracks() });
		const base = {
			trackId: "main",
			elementId: "clip",
			clearPaths: [
				"transform.positionX",
				"transform.positionY",
				"transform.rotate",
			],
			from: ticksAt({ seconds: 0 }),
			to: ticksAt({ seconds: 4 }),
		};

		new ApplyKeyframeSeriesCommand({ ...base, series: seriesOf() }).execute();
		new ApplyKeyframeSeriesCommand({
			...base,
			series: seriesOf({ offset: 100 }),
		}).execute();

		expect(keysOf({ editor, propertyPath: "transform.positionX" })).toEqual([
			[0, 100],
			[0.5, 105],
			[1, 110],
		]);
	});

	test("undo puts the clip back exactly as it was, redo applies the same keys", () => {
		const { editor, state } = mount({ tracks: stabilisedTracks() });
		const original = structuredClone(state.tracks);
		const command = new ApplyKeyframeSeriesCommand({
			trackId: "main",
			elementId: "clip",
			series: seriesOf(),
			from: ticksAt({ seconds: 0 }),
			to: ticksAt({ seconds: 4 }),
		});

		command.execute();
		const applied = keysOf({ editor, propertyPath: "transform.positionX" });

		command.undo();
		expect(state.tracks).toEqual(original);

		command.redo();
		expect(keysOf({ editor, propertyPath: "transform.positionX" })).toEqual(
			applied,
		);
	});

	test("leaves keys outside the cleared range alone", () => {
		const { editor } = mount({ tracks: stabilisedTracks() });

		new ApplyKeyframeSeriesCommand({
			trackId: "main",
			elementId: "clip",
			series: [
				{
					propertyPath: "transform.positionX",
					keys: [{ time: ticksAt({ seconds: 3 }), value: 42 }],
				},
			],
			clearPaths: ["transform.positionX"],
			from: ticksAt({ seconds: 0 }),
			to: ticksAt({ seconds: 1 }),
		}).execute();

		expect(keysOf({ editor, propertyPath: "transform.positionX" })).toEqual([
			[3, 42],
		]);
	});
});

describe("removeStabilisation", () => {
	test("deletes the keys it wrote and reports whether there was anything to remove", () => {
		const { editor } = mount({ tracks: stabilisedTracks() });

		new ApplyKeyframeSeriesCommand({
			trackId: "main",
			elementId: "clip",
			series: seriesOf(),
			clearPaths: [
				"transform.positionX",
				"transform.positionY",
				"transform.rotate",
			],
			from: ticksAt({ seconds: 0 }),
			to: ticksAt({ seconds: 4 }),
		}).execute();
		expect(
			keysOf({ editor, propertyPath: "transform.positionX" }),
		).toHaveLength(3);

		expect(
			removeStabilisation({ editor, trackId: "main", elementId: "clip" }),
		).toBe(true);

		expect(keysOf({ editor, propertyPath: "transform.positionX" })).toEqual([]);
		expect(keysOf({ editor, propertyPath: "transform.rotate" })).toEqual([]);
		expect(
			removeStabilisation({ editor, trackId: "main", elementId: "clip" }),
		).toBe(false);
	});
});
