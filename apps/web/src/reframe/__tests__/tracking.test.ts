import { afterEach, expect, spyOn, test } from "bun:test";
import { getElementKeyframes } from "@/animation";
import { ApplyKeyframeSeriesCommand } from "@/commands";
import { EditorCore } from "@/core";
import { fakeEditor, videoClip } from "@/editing/__tests__/fixtures";
import {
	headCentroid,
	maskBounds,
	panToCentre,
	targetCentre,
	TRACK_ZOOM,
} from "@/reframe/path";
import { removeCameraTracking } from "@/reframe/reframe-clip";
import type { SceneTracks } from "@/timeline";
import { mediaTime, TICKS_PER_SECOND } from "@/wasm";

/** 4 wide x 10 tall, subject in column 1 for rows 2..9. */
function maskA() {
	const width = 4;
	const height = 10;
	const data = new Float32Array(width * height);
	for (let y = 2; y <= 9; y++) {
		data[y * width + 1] = 1;
	}
	return { data, width, height };
}

function emptyMask() {
	return { data: new Float32Array(4 * 10), width: 4, height: 10 };
}

test("maskBounds measures the subject at pixel edges", () => {
	expect(maskBounds({ mask: maskA() })).toEqual({
		left: 0.25,
		right: 0.5,
		top: 0.2,
		bottom: 1,
	});
});

test("maskBounds of an all-zero mask is null", () => {
	expect(maskBounds({ mask: emptyMask() })).toBeNull();
});

test("headCentroid takes the unweighted centre of the top 22% band", () => {
	expect(headCentroid({ mask: maskA() })).toEqual({ x: 0.375, y: 0.3 });
});

test("headCentroid of an all-zero mask is null", () => {
	expect(headCentroid({ mask: emptyMask() })).toBeNull();
});

test("targetCentre body is the centre of the subject bounds", () => {
	expect(targetCentre({ mask: maskA(), target: "body" })).toEqual({
		x: 0.375,
		y: 0.6,
	});
});

test("targetCentre head is the head centroid", () => {
	expect(targetCentre({ mask: maskA(), target: "head" })).toEqual({
		x: 0.375,
		y: 0.3,
	});
});

test("targetCentre of an all-zero mask is null for both targets", () => {
	expect(targetCentre({ mask: emptyMask(), target: "head" })).toBeNull();
	expect(targetCentre({ mask: emptyMask(), target: "body" })).toBeNull();
});

test("panToCentre centres the target and clamps at the frame edges", () => {
	expect(
		panToCentre({ centre: 0.375, displayed: 2000, canvas: 1000 }),
	).toBeCloseTo(250, 10);
	expect(
		panToCentre({ centre: 0.1, displayed: 2000, canvas: 1000 }),
	).toBeCloseTo(500, 10);
	expect(
		panToCentre({ centre: 0.5, displayed: 2000, canvas: 1000 }),
	).toBeCloseTo(0, 10);
	expect(
		panToCentre({ centre: 0.9, displayed: 2000, canvas: 1000 }),
	).toBeCloseTo(-500, 10);
	// A clip smaller than the canvas has nowhere to pan.
	expect(
		panToCentre({ centre: 0.1, displayed: 800, canvas: 1000 }),
	).toBeCloseTo(0, 10);
});

test("TRACK_ZOOM zooms heads twice and bodies 1.4x", () => {
	expect(TRACK_ZOOM).toEqual({ head: 2, body: 1.4 });
});

const spies: { mockRestore: () => void }[] = [];

afterEach(() => {
	for (const spy of spies.splice(0)) spy.mockRestore();
});

/** A tracked clip: zoomed scale, a resting position and its camera keys. */
function trackedTracks(): SceneTracks {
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
						"transform.positionX": 12,
						"transform.positionY": -4,
						"transform.scaleX": 4,
						"transform.scaleY": 4,
						cameraTracking: "head",
					},
				},
			],
		},
		overlay: [],
		audio: [],
	};
}

function mount() {
	const fake = fakeEditor({ tracks: trackedTracks() });
	spies.push(spyOn(EditorCore, "getInstance").mockReturnValue(fake.editor));
	new ApplyKeyframeSeriesCommand({
		trackId: "main",
		elementId: "clip",
		series: [
			{
				propertyPath: "transform.positionX",
				keys: [{ time: mediaTime({ ticks: 0 }), value: 250 }],
			},
			{
				propertyPath: "transform.positionY",
				keys: [{ time: mediaTime({ ticks: TICKS_PER_SECOND }), value: 30 }],
			},
		],
		from: mediaTime({ ticks: 0 }),
		to: mediaTime({ ticks: 4 * TICKS_PER_SECOND }),
	}).execute();
	return fake;
}

function clipElement({
	editor,
}: {
	editor: ReturnType<typeof fakeEditor>["editor"];
}) {
	const element = editor.scenes
		.getActiveScene()
		.tracks.main.elements.find((candidate) => candidate.id === "clip");
	if (!element) throw new Error("clip element not found");
	return element;
}

test("removeCameraTracking clears the keys, the zoom and the target", () => {
	const { editor } = mount();

	expect(
		removeCameraTracking({ editor, trackId: "main", elementId: "clip" }),
	).toBe(true);

	const element = clipElement({ editor });
	expect(
		getElementKeyframes({ animations: element.animations }).filter(
			(keyframe) =>
				keyframe.propertyPath === "transform.positionX" ||
				keyframe.propertyPath === "transform.positionY",
		),
	).toEqual([]);
	expect(element.params["transform.scaleX"]).toBeCloseTo(2, 10);
	expect(element.params["transform.scaleY"]).toBeCloseTo(2, 10);
	expect(element.params["transform.positionX"]).toBe(12);
	expect(element.params["transform.positionY"]).toBe(-4);
	expect(element.params.cameraTracking).not.toBe("head");

	expect(
		removeCameraTracking({ editor, trackId: "main", elementId: "clip" }),
	).toBe(false);
});
