/**
 * A preset tile writes every relight parameter at once, so the effect panel commits a
 * single change and one undo restores the previous look. These run against the real
 * TimelineManager and CommandManager rather than a stub.
 */
import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { EditorCore } from "@/core";
import { fakeEditor, videoClip } from "@/editing/__tests__/fixtures";
import {
	RELIGHT_EFFECT_TYPE,
	mergeRelightPreset,
	type RelightPresetKey,
	resolveRelightParameters,
} from "@/effects/definitions/relight";
import type { ParamValues } from "@/params";
import type { SceneTracks, VisualElement } from "@/timeline";

const EFFECT_ID = "relight_1";

const STARTING_PARAMS: ParamValues = {
	angle: 10,
	strength: 0.15,
	softness: 0.85,
	warmth: -0.6,
	ambient: 0.4,
	rim: false,
};

const openTests: Array<{ mockRestore: () => void }> = [];

afterEach(() => {
	for (const spy of openTests.splice(0)) {
		spy.mockRestore();
	}
});

function relightTracks(): SceneTracks {
	const clip: VisualElement = {
		...videoClip({ id: "a", start: 0, duration: 4 }),
		effects: [
			{
				id: EFFECT_ID,
				type: RELIGHT_EFFECT_TYPE,
				params: { ...STARTING_PARAMS },
				enabled: true,
			},
		],
	};
	return {
		main: {
			id: "main",
			name: "Main",
			type: "video",
			muted: false,
			hidden: false,
			elements: [clip],
		},
		overlay: [],
		audio: [],
	};
}

/** The fake editor is not the app singleton, and track snapshots resolve their editor from it. */
function fakeRelightEditor(): ReturnType<typeof fakeEditor> {
	const harness = fakeEditor({ tracks: relightTracks() });
	openTests.push(
		spyOn(EditorCore, "getInstance").mockReturnValue(harness.editor),
	);
	return harness;
}

function relightEffect({ tracks }: { tracks: SceneTracks }) {
	const clip = tracks.main.elements[0] as VisualElement;
	return clip.effects?.find((effect) => effect.id === EFFECT_ID);
}

/** Exactly what clicking a tile does: patch this effect's params, preview once, commit once. */
function applyPreset({
	editor,
	tracks,
	preset,
}: {
	editor: ReturnType<typeof fakeEditor>["editor"];
	tracks: SceneTracks;
	preset: RelightPresetKey;
}) {
	const clip = tracks.main.elements[0] as VisualElement;
	const patched = (clip.effects ?? []).map((effect) =>
		effect.id === EFFECT_ID
			? {
					...effect,
					params: mergeRelightPreset({ params: effect.params, preset }),
				}
			: effect,
	);
	editor.timeline.previewElements({
		updates: [
			{ trackId: "main", elementId: "a", updates: { effects: patched } },
		],
	});
	editor.timeline.commitPreview();
}

describe("relight presets", () => {
	test("a preset writes every parameter and one undo restores them all", () => {
		const { editor, state } = fakeRelightEditor();

		applyPreset({ editor, tracks: state.tracks, preset: "back" });

		const applied = relightEffect({ tracks: state.tracks });
		expect(resolveRelightParameters({ params: applied?.params ?? {} })).toEqual(
			{
				angle: 90,
				strength: 0.7,
				softness: 0.3,
				warmth: 0,
				ambient: 0.4,
				rim: true,
			},
		);
		expect(applied?.enabled).toBe(true);

		editor.command.undo();

		expect(relightEffect({ tracks: state.tracks })?.params).toEqual(
			STARTING_PARAMS,
		);
	});

	test("switching from the rim preset to another clears rim again", () => {
		const { editor, state } = fakeRelightEditor();

		applyPreset({ editor, tracks: state.tracks, preset: "back" });
		applyPreset({ editor, tracks: state.tracks, preset: "natural" });

		expect(
			resolveRelightParameters({
				params: relightEffect({ tracks: state.tracks })?.params ?? {},
			}),
		).toEqual({
			angle: 315,
			strength: 0.35,
			softness: 0.7,
			warmth: 0.1,
			ambient: 0.4,
			rim: false,
		});
	});
});
