import { afterEach, expect, test, spyOn } from "bun:test";
import {
	getCurveHandlesForNormalizedCubicBezier,
	getEditableScalarChannels,
	getElementKeyframes,
} from "@/animation";
import { ApplyMotionCommand } from "@/commands/timeline/element";
import { EditorCore } from "@/core";
import { fakeEditor, videoClip } from "@/editing/__tests__/fixtures";
import {
	type MotionPhase,
	type MotionPresetId,
	type MotionPath,
	planMotion,
	type RestingValues,
} from "@/motion";
import { EASE_OUT } from "@/motion/presets";
import type { SceneTracks } from "@/timeline";
import { mediaTime, TICKS_PER_SECOND } from "@/wasm";

type Mounted = ReturnType<typeof fakeEditor>;

const CLIP = 4 * TICKS_PER_SECOND;
const MOTION_END = Math.round(0.5 * TICKS_PER_SECOND);

const RESTING: RestingValues = {
	positionX: 10,
	positionY: 0,
	scaleX: 1,
	scaleY: 1,
	rotate: 0,
	opacity: 1,
};

const CANVAS = { width: 1920, height: 1080 };

const spies: { mockRestore: () => void }[] = [];

afterEach(() => {
	for (const spy of spies.splice(0)) spy.mockRestore();
});

function mount({ tracks }: { tracks: SceneTracks }): Mounted {
	const fake = fakeEditor({ tracks });
	spies.push(spyOn(EditorCore, "getInstance").mockReturnValue(fake.editor));
	return fake;
}

/** A four-second video clip resting at the values the plans start from. */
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

function keyframesOf({
	editor,
	propertyPath,
}: {
	editor: Mounted["editor"];
	propertyPath: MotionPath;
}) {
	return getElementKeyframes({
		animations: clipElement({ editor }).animations,
	})
		.filter((keyframe) => keyframe.propertyPath === propertyPath)
		.sort((left, right) => left.time - right.time);
}

function scalarChannelOf({
	editor,
	propertyPath,
}: {
	editor: Mounted["editor"];
	propertyPath: MotionPath;
}) {
	const channel = getEditableScalarChannels({
		animations: clipElement({ editor }).animations,
		propertyPath,
	})?.channels[0]?.channel;
	if (!channel) throw new Error(`no scalar channel for ${propertyPath}`);
	return channel;
}

const plansFor = ({
	presetId,
	phase,
}: {
	presetId: MotionPresetId;
	phase: MotionPhase;
}) =>
	planMotion({
		presetId,
		phase,
		elementDuration: CLIP,
		resting: RESTING,
		canvas: CANVAS,
	});

test("writes a fade in plan as an opacity pair whose first segment is a bezier", () => {
	const { editor } = mount({ tracks: motionTracks() });

	new ApplyMotionCommand({
		trackId: "main",
		elementId: "clip",
		plans: plansFor({ presetId: "fade", phase: "in" }),
		phase: "in",
	}).execute();

	const keyframes = keyframesOf({ editor, propertyPath: "opacity" });
	expect(keyframes.map((keyframe) => Number(keyframe.time))).toEqual([
		0,
		MOTION_END,
	]);
	expect(keyframes.map((keyframe) => keyframe.value)).toEqual([0, 1]);
	expect(keyframes.map((keyframe) => keyframe.interpolation)).toEqual([
		"bezier",
		"linear",
	]);

	const channel = scalarChannelOf({ editor, propertyPath: "opacity" });
	const [leftKey, rightKey] = channel.keys;
	if (!leftKey || !rightKey) throw new Error("expected two opacity keys");
	const expected = getCurveHandlesForNormalizedCubicBezier({
		leftKey: {
			id: "left",
			time: mediaTime({ ticks: 0 }),
			value: 0,
			segmentToNext: "bezier",
			tangentMode: "flat",
		},
		rightKey: {
			id: "right",
			time: mediaTime({ ticks: MOTION_END }),
			value: 1,
			segmentToNext: "linear",
			tangentMode: "flat",
		},
		cubicBezier: EASE_OUT,
	});
	if (!expected) throw new Error("expected handles for the ease out curve");
	expect(leftKey.rightHandle).toEqual(expected.rightHandle);
	expect(rightKey.leftHandle).toEqual(expected.leftHandle);
});

test("fade in then fade out keeps both pairs and reapplying fade in replaces only the first", () => {
	const { editor } = mount({ tracks: motionTracks() });

	new ApplyMotionCommand({
		trackId: "main",
		elementId: "clip",
		plans: plansFor({ presetId: "fade", phase: "in" }),
		phase: "in",
	}).execute();
	new ApplyMotionCommand({
		trackId: "main",
		elementId: "clip",
		plans: plansFor({ presetId: "fade", phase: "out" }),
		phase: "out",
	}).execute();

	const applied = keyframesOf({ editor, propertyPath: "opacity" });
	expect(applied.map((keyframe) => Number(keyframe.time))).toEqual([
		0,
		MOTION_END,
		CLIP - MOTION_END,
		CLIP,
	]);
	expect(applied.map((keyframe) => keyframe.value)).toEqual([0, 1, 1, 0]);

	new ApplyMotionCommand({
		trackId: "main",
		elementId: "clip",
		plans: plansFor({ presetId: "fade", phase: "in" }),
		phase: "in",
	}).execute();

	const reapplied = keyframesOf({ editor, propertyPath: "opacity" });
	expect(reapplied.map((keyframe) => Number(keyframe.time))).toEqual([
		0,
		MOTION_END,
		CLIP - MOTION_END,
		CLIP,
	]);
	expect(reapplied.map((keyframe) => keyframe.value)).toEqual([0, 1, 1, 0]);
});

test("writes a pop in plan as three scale keys per axis with the planned values", () => {
	const { editor } = mount({ tracks: motionTracks() });

	new ApplyMotionCommand({
		trackId: "main",
		elementId: "clip",
		plans: plansFor({ presetId: "pop", phase: "in" }),
		phase: "in",
	}).execute();

	for (const propertyPath of [
		"transform.scaleX",
		"transform.scaleY",
	] as const) {
		const keyframes = keyframesOf({ editor, propertyPath });
		expect(keyframes).toHaveLength(3);
		expect(keyframes.map((keyframe) => Number(keyframe.time))).toEqual([
			0,
			Math.round(MOTION_END * 0.7),
			MOTION_END,
		]);
		expect(keyframes.map((keyframe) => keyframe.value)).toEqual([0.3, 1.1, 1]);
	}
});

test("writes a slide left in plan as position keys from off-canvas back to the resting X", () => {
	const { editor } = mount({ tracks: motionTracks() });

	new ApplyMotionCommand({
		trackId: "main",
		elementId: "clip",
		plans: plansFor({ presetId: "slide-left", phase: "in" }),
		phase: "in",
	}).execute();

	const keyframes = keyframesOf({
		editor,
		propertyPath: "transform.positionX",
	});
	expect(keyframes.map((keyframe) => Number(keyframe.time))).toEqual([
		0,
		MOTION_END,
	]);
	expect(keyframes.map((keyframe) => keyframe.value)).toEqual([1930, 10]);
});

test("undo restores the exact original tracks and redo gives the same keyframes", () => {
	const { editor, state } = mount({ tracks: motionTracks() });
	const original = structuredClone(state.tracks);
	const command = new ApplyMotionCommand({
		trackId: "main",
		elementId: "clip",
		plans: plansFor({ presetId: "pop", phase: "in" }),
		phase: "in",
	});

	command.execute();
	const applied = keyframesOf({ editor, propertyPath: "transform.scaleX" }).map(
		({ time, value, interpolation }) => ({ time, value, interpolation }),
	);
	expect(applied).toHaveLength(3);

	command.undo();
	expect(state.tracks).toEqual(original);

	command.redo();
	const redone = keyframesOf({ editor, propertyPath: "transform.scaleX" }).map(
		({ time, value, interpolation }) => ({ time, value, interpolation }),
	);
	expect(redone).toEqual(applied);
});

test("leaves the tracks untouched for an unknown element", () => {
	const { state } = mount({ tracks: motionTracks() });
	const before = structuredClone(state.tracks);

	new ApplyMotionCommand({
		trackId: "main",
		elementId: "missing",
		plans: plansFor({ presetId: "fade", phase: "in" }),
		phase: "in",
	}).execute();

	expect(state.tracks).toEqual(before);
});
