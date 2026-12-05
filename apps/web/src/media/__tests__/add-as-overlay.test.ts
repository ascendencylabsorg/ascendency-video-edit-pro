import { afterEach, expect, spyOn, test } from "bun:test";
import { InsertElementCommand } from "@/commands/timeline/element/insert-element";
import { EditorCore } from "@/core";
import { fakeEditor, videoClip } from "@/editing/__tests__/fixtures";
import { overlayPlacement } from "@/media/add-as-overlay";
import { addAssetToTimeline } from "@/media-index";
import type { MediaAsset } from "@/media/types";
import type { SceneTracks } from "@/timeline";
import { buildElementFromMedia } from "@/timeline/element-utils";
import { mediaTimeFromSeconds } from "@/wasm";

const ticks = (seconds: number) => mediaTimeFromSeconds({ seconds });

/** One clip 0–4 s on the main track, nothing else. */
function tracks(): SceneTracks {
	return {
		main: {
			id: "main",
			name: "Main",
			type: "video",
			muted: false,
			hidden: false,
			elements: [videoClip({ id: "a", start: 0, duration: 4 })],
		},
		overlay: [],
		audio: [],
	};
}

let restore: (() => void) | null = null;

afterEach(() => {
	restore?.();
	restore = null;
});

function mount() {
	const setup = fakeEditor({ tracks: tracks() });
	const spy = spyOn(EditorCore, "getInstance").mockReturnValue(setup.editor);
	restore = () => spy.mockRestore();
	return setup;
}

function overlayElement({ startSeconds }: { startSeconds: number }) {
	return buildElementFromMedia({
		mediaId: "media_pip",
		mediaType: "video",
		name: "Picture in picture",
		duration: ticks(3),
		startTime: ticks(startSeconds),
	});
}

function videoAsset({ duration }: { duration: number }): MediaAsset {
	return {
		id: "media_pip",
		name: "Picture in picture.mp4",
		type: "video",
		duration,
		file: new File([], "pip.mp4"),
	};
}

test("inserting with overlayPlacement puts the clip on a new overlay track and leaves main alone", () => {
	const setup = mount();
	const mainBefore = structuredClone(setup.state.tracks.main.elements);
	// Past the end of the main clip, where the main track has room: an auto
	// placement would drop the clip there, an overlay must not.
	const playhead = ticks(6);

	setup.command.execute({
		command: new InsertElementCommand({
			element: overlayElement({ startSeconds: 6 }),
			placement: overlayPlacement(),
		}),
	});

	const { tracks: after } = setup.state;
	expect(after.main.elements).toEqual(mainBefore);
	expect(after.overlay).toHaveLength(1);
	const overlayTrack = after.overlay[0];
	expect(overlayTrack?.id).not.toBe("main");
	expect(overlayTrack?.type).toBe("video");
	expect(overlayTrack?.elements).toHaveLength(1);
	expect(overlayTrack?.elements[0]?.startTime).toBe(playhead);
});

test("an overlay is added above the main track even when the playhead is over the main clip", () => {
	const setup = mount();
	const mainBefore = structuredClone(setup.state.tracks.main.elements);

	setup.editor.timeline.insertElement({
		element: overlayElement({ startSeconds: 2 }),
		placement: overlayPlacement(),
	});

	const { tracks: after } = setup.state;
	expect(after.main.elements).toEqual(mainBefore);
	expect(after.main.elements).toHaveLength(1);
	expect(after.overlay).toHaveLength(1);
	expect(after.overlay[0]?.elements).toHaveLength(1);
	expect(after.overlay[0]?.elements[0]?.startTime).toBe(ticks(2));
});

test("a second overlay is added on its own track above the first one", () => {
	const setup = mount();

	setup.command.execute({
		command: new InsertElementCommand({
			element: overlayElement({ startSeconds: 6 }),
			placement: overlayPlacement(),
		}),
	});
	const firstElement = setup.state.tracks.overlay[0]?.elements[0];
	const firstElementId = firstElement?.id;

	setup.command.execute({
		command: new InsertElementCommand({
			element: overlayElement({ startSeconds: 6 }),
			placement: overlayPlacement(),
		}),
	});

	const { tracks: after } = setup.state;
	expect(after.overlay).toHaveLength(2);
	// The new track goes on top, so the older overlay keeps its clip untouched below it.
	expect(after.overlay[1]?.elements).toHaveLength(1);
	expect(after.overlay[1]?.elements[0]).toEqual(firstElement);
	expect(after.overlay[0]?.elements).toHaveLength(1);
	expect(after.overlay[0]?.elements[0]?.id).not.toBe(firstElementId);
});

test("addAssetToTimeline passes overlayPlacement through to the insert command", () => {
	const setup = mount();
	const mainBefore = structuredClone(setup.state.tracks.main.elements);

	addAssetToTimeline({
		editor: setup.editor,
		asset: videoAsset({ duration: 3 }),
		startTime: ticks(6),
		placement: overlayPlacement(),
	});

	const { tracks: after } = setup.state;
	expect(after.main.elements).toEqual(mainBefore);
	expect(after.overlay).toHaveLength(1);
	expect(after.overlay[0]?.elements).toHaveLength(1);
	expect(after.overlay[0]?.elements[0]?.startTime).toBe(ticks(6));
});

test("addAssetToTimeline still defaults to the auto placement", () => {
	const setup = mount();

	addAssetToTimeline({
		editor: setup.editor,
		asset: videoAsset({ duration: 3 }),
		startTime: ticks(6),
	});

	const { tracks: after } = setup.state;
	expect(after.overlay).toHaveLength(0);
	expect(after.main.elements).toHaveLength(2);
});

test("overlayPlacement returns the same object shape on every call", () => {
	expect(overlayPlacement()).toEqual(overlayPlacement());
	expect(overlayPlacement()).toEqual({
		mode: "new-overlay-track",
		trackType: "video",
		index: 0,
	});
});
