import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { EditorCore } from "@/core";
import { registerDefaultEffects } from "@/effects";
import {
	findDeflickerEffect,
	hasDeflickerFix,
	removeDeflicker,
} from "@/deflicker/deflicker-clip";
import {
	fakeEditor,
	sampleTracks,
	videoClip,
} from "@/editing/__tests__/fixtures";
import type { SceneTracks, VideoElement } from "@/timeline";
import { mediaTime } from "@/wasm";

type Mounted = ReturnType<typeof fakeEditor>;

const spies: { mockRestore: () => void }[] = [];

registerDefaultEffects();

afterEach(() => {
	for (const spy of spies.splice(0)) spy.mockRestore();
});

function mount({ tracks }: { tracks: SceneTracks }): Mounted {
	const fake = fakeEditor({ tracks });
	spies.push(spyOn(EditorCore, "getInstance").mockReturnValue(fake.editor));
	return fake;
}

function clipTracks(): SceneTracks {
	const tracks = sampleTracks();
	tracks.main.elements = [videoClip({ id: "clip", start: 0, duration: 4 })];
	return tracks;
}

function clipOf({ editor }: { editor: Mounted["editor"] }): VideoElement {
	const element = editor.scenes
		.getActiveScene()
		.tracks.main.elements.find((candidate) => candidate.id === "clip");
	if (!element || element.type !== "video") throw new Error("clip not found");
	return element;
}

/** Adds a Colour adjust effect the way deflickerClip does, plus one Brightness key. */
function addFlickerFix({ editor }: { editor: Mounted["editor"] }): string {
	const effectId = editor.timeline.addClipEffect({
		trackId: "main",
		elementId: "clip",
		effectType: "colour-adjust",
	});
	editor.timeline.upsertEffectParamKeyframe({
		trackId: "main",
		elementId: "clip",
		effectId,
		paramKey: "brightness",
		time: mediaTime({ ticks: 0 }),
		value: 4,
	});
	return effectId;
}

describe("deflicker fix", () => {
	test("recognises a Colour adjust whose only keyframed slider is Brightness", () => {
		const { editor } = mount({ tracks: clipTracks() });
		const effectId = addFlickerFix({ editor });

		expect(hasDeflickerFix({ element: clipOf({ editor }) })).toBe(true);
		expect(findDeflickerEffect({ element: clipOf({ editor }) })?.id).toBe(
			effectId,
		);
	});

	test("ignores a Colour adjust that also moves another slider", () => {
		const { editor } = mount({ tracks: clipTracks() });
		const effectId = addFlickerFix({ editor });
		editor.timeline.upsertEffectParamKeyframe({
			trackId: "main",
			elementId: "clip",
			effectId,
			paramKey: "saturation",
			time: mediaTime({ ticks: 0 }),
			value: 10,
		});

		expect(hasDeflickerFix({ element: clipOf({ editor }) })).toBe(false);
	});

	test("removes only the flicker effect and reports what it did", () => {
		const { editor } = mount({ tracks: clipTracks() });
		addFlickerFix({ editor });

		expect(
			removeDeflicker({ editor, element: clipOf({ editor }), trackId: "main" }),
		).toBe(true);
		expect(clipOf({ editor }).effects ?? []).toHaveLength(0);
		expect(
			removeDeflicker({ editor, element: clipOf({ editor }), trackId: "main" }),
		).toBe(false);
	});
});
