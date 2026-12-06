import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { buildMaskParamPath } from "@/animation";
import { getElementKeyframes } from "@/animation/keyframe-query";
import { UpsertMaskParamKeyframeCommand } from "@/commands/timeline/element/keyframes";
import { EditorCore } from "@/core";
import {
	fakeEditor,
	sampleTracks,
	videoClip,
} from "@/editing/__tests__/fixtures";
import { registerDefaultMasks } from "@/masks";
import type { Mask } from "@/masks/types";
import type { SceneTracks, VideoElement } from "@/timeline";
import { mediaTimeFromSeconds } from "@/wasm";

type Mounted = ReturnType<typeof fakeEditor>;

const spies: { mockRestore: () => void }[] = [];

registerDefaultMasks();

afterEach(() => {
	for (const spy of spies.splice(0)) spy.mockRestore();
});

function mount({ tracks }: { tracks: SceneTracks }): Mounted {
	const fake = fakeEditor({ tracks });
	spies.push(spyOn(EditorCore, "getInstance").mockReturnValue(fake.editor));
	return fake;
}

function rectangleMask(): Mask {
	return {
		id: "mask_1",
		type: "rectangle",
		params: {
			feather: 0,
			inverted: false,
			strokeColor: "#ffffff",
			strokeWidth: 0,
			strokeAlign: "center",
			centerX: 0,
			centerY: 0,
			width: 0.6,
			height: 0.6,
			rotation: 0,
			scale: 1,
		},
	};
}

function tracksWithMask(): SceneTracks {
	const tracks = sampleTracks();
	const clip: VideoElement = videoClip({
		id: "clip",
		start: 0,
		duration: 4,
	});
	tracks.main.elements = [{ ...clip, masks: [rectangleMask()] }];
	return tracks;
}

function clipOf({ editor }: { editor: Mounted["editor"] }): VideoElement {
	const element = editor.scenes
		.getActiveScene()
		.tracks.main.elements.find((candidate) => candidate.id === "clip");
	if (!element || element.type !== "video") throw new Error("clip not found");
	return element;
}

describe("upsert mask param keyframe", () => {
	test("adds a keyframe at the given time and undo removes it", () => {
		const { editor, command } = mount({ tracks: tracksWithMask() });
		const time = mediaTimeFromSeconds({ seconds: 1 });
		const keyframe = new UpsertMaskParamKeyframeCommand({
			trackId: "main",
			elementId: "clip",
			maskId: "mask_1",
			paramKey: "feather",
			time,
			value: 20,
		});

		command.execute({ command: keyframe });

		const added = getElementKeyframes({
			animations: clipOf({ editor }).animations,
		});
		expect(added).toHaveLength(1);
		expect(added[0]?.propertyPath).toBe(
			buildMaskParamPath({ maskId: "mask_1", paramKey: "feather" }),
		);
		expect(added[0]?.time).toBe(time);
		expect(added[0]?.value).toBe(20);

		command.undo();

		expect(
			getElementKeyframes({ animations: clipOf({ editor }).animations }),
		).toHaveLength(0);
	});
});
