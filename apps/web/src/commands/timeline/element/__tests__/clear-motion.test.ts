import { afterEach, expect, test, spyOn } from "bun:test";
import { getElementKeyframes } from "@/animation";
import type { ScalarAnimationChannel } from "@/animation/types";
import { ApplyMotionCommand } from "@/commands/timeline/element";
import { ClearMotionCommand } from "@/commands/timeline/element/clear-motion";
import { EditorCore } from "@/core";
import { fakeEditor, videoClip } from "@/editing/__tests__/fixtures";
import { planLoop, type RestingValues } from "@/motion";
import { hasMotion, MOTION_PATHS } from "@/motion/clear";
import type { SceneTracks } from "@/timeline";
import { mediaTime, TICKS_PER_SECOND } from "@/wasm";

type Mounted = ReturnType<typeof fakeEditor>;

const CLIP = 4 * TICKS_PER_SECOND;

const RESTING: RestingValues = {
	positionX: 10,
	positionY: 0,
	scaleX: 1,
	scaleY: 1,
	rotate: 0,
	opacity: 1,
};

const spies: { mockRestore: () => void }[] = [];

afterEach(() => {
	for (const spy of spies.splice(0)) spy.mockRestore();
});

function mount({ tracks }: { tracks: SceneTracks }): Mounted {
	const fake = fakeEditor({ tracks });
	spies.push(spyOn(EditorCore, "getInstance").mockReturnValue(fake.editor));
	return fake;
}

function volumeChannel(): ScalarAnimationChannel {
	return {
		keys: [
			{
				id: "volume-key",
				time: mediaTime({ ticks: 0 }),
				value: -6,
				segmentToNext: "linear",
				tangentMode: "flat",
			},
		],
	};
}

/** A four-second clip with a hand-authored volume key but no motion yet. */
function motionTracks(): SceneTracks {
	return {
		main: {
			id: "main",
			name: "Main",
			type: "video",
			muted: false,
			hidden: false,
			elements: [
				{
					...videoClip({ id: "clip", start: 0, duration: 4 }),
					params: {
						opacity: 1,
						volume: 0,
						"transform.positionX": RESTING.positionX,
						"transform.positionY": RESTING.positionY,
						"transform.scaleX": RESTING.scaleX,
						"transform.scaleY": RESTING.scaleY,
						"transform.rotate": RESTING.rotate,
					},
					animations: { volume: volumeChannel() },
				},
			],
		},
		overlay: [],
		audio: [],
	};
}

function clipElement({ editor }: { editor: Mounted["editor"] }) {
	const element = editor.scenes
		.getActiveScene()
		.tracks.main.elements.find((candidate) => candidate.id === "clip");
	if (!element) throw new Error("clip element not found");
	return element;
}

function applyPulse({ trackId = "main" }: { trackId?: string } = {}) {
	return new ApplyMotionCommand({
		trackId,
		elementId: "clip",
		plans: planLoop({
			presetId: "pulse",
			elementDuration: CLIP,
			resting: RESTING,
		}),
		phase: "in",
	});
}

test("clears an applied pulse loop but keeps the pre-existing volume key", () => {
	const { editor } = mount({ tracks: motionTracks() });

	applyPulse().execute();
	expect(hasMotion({ animations: clipElement({ editor }).animations })).toBe(
		true,
	);

	new ClearMotionCommand({ trackId: "main", elementId: "clip" }).execute();

	const animations = clipElement({ editor }).animations;
	expect(hasMotion({ animations })).toBe(false);
	for (const propertyPath of MOTION_PATHS) {
		expect(animations?.[propertyPath]).toBeUndefined();
	}

	const volumeKeyframes = getElementKeyframes({ animations }).filter(
		(keyframe) => keyframe.propertyPath === "volume",
	);
	expect(volumeKeyframes.map((keyframe) => keyframe.value)).toEqual([-6]);
});

test("undo restores the exact tracks that were there before the clear", () => {
	const { state } = mount({ tracks: motionTracks() });

	applyPulse().execute();
	const before = structuredClone(state.tracks);

	const command = new ClearMotionCommand({
		trackId: "main",
		elementId: "clip",
	});
	command.execute();
	expect(state.tracks).not.toEqual(before);

	command.undo();
	expect(state.tracks).toEqual(before);
});

test("leaves the tracks untouched for an unknown element", () => {
	const { state } = mount({ tracks: motionTracks() });
	const before = structuredClone(state.tracks);

	new ClearMotionCommand({ trackId: "main", elementId: "missing" }).execute();

	expect(state.tracks).toEqual(before);
});
