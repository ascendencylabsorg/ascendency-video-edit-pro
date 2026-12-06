import { afterEach, expect, spyOn, test } from "bun:test";
import { FreezeFrameCommand } from "@/commands/timeline/element/freeze-frame";
import { EditorCore } from "@/core";
import { fakeEditor, videoClip } from "@/editing/__tests__/fixtures";
import type { SceneTracks, VideoElement } from "@/timeline";
import { buildElementFromMedia } from "@/timeline/element-utils";
import { FREEZE_FRAME_TICKS } from "@/timeline/freeze-frame";
import { mediaTime, mediaTimeFromSeconds } from "@/wasm";

const s = 120_000;

function tracksFor({ elements }: { elements: VideoElement[] }): SceneTracks {
	return {
		main: {
			id: "main",
			name: "Main",
			type: "video",
			muted: false,
			hidden: false,
			elements,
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

function mount({ elements }: { elements: VideoElement[] }) {
	const setup = fakeEditor({ tracks: tracksFor({ elements }) });
	const spy = spyOn(EditorCore, "getInstance").mockReturnValue(setup.editor);
	restore = () => spy.mockRestore();
	return setup;
}

function stillElement({
	ticks = FREEZE_FRAME_TICKS,
}: {
	ticks?: number;
} = {}) {
	return buildElementFromMedia({
		mediaId: "media_still",
		mediaType: "image",
		name: "Freeze frame",
		duration: mediaTime({ ticks }),
		startTime: mediaTime({ ticks: 2 * s }),
	});
}

const shape = ({
	elements,
}: {
	elements: SceneTracks["main"]["elements"];
}): [number, number, string][] =>
	elements.map((element) => [
		element.startTime,
		element.duration,
		element.type,
	]);

test("splits the clip, inserts a 3 s still between the halves, and ripples the rest right", () => {
	const setup = mount({
		elements: [
			videoClip({ id: "a", start: 0, duration: 4 }),
			videoClip({ id: "b", start: 4, duration: 2 }),
		],
	});

	setup.command.execute({
		command: new FreezeFrameCommand({
			trackId: "main",
			elementId: "a",
			splitTime: mediaTimeFromSeconds({ seconds: 2 }),
			imageElement: stillElement(),
		}),
	});

	const elements = setup.state.tracks.main.elements;

	expect(shape({ elements })).toEqual([
		[0, 240_000, "video"],
		[240_000, 360_000, "image"],
		[600_000, 240_000, "video"],
		[840_000, 240_000, "video"],
	]);
});

test("a 5 s still holds for 5 s and pushes the rest right by the same length", () => {
	const setup = mount({
		elements: [
			videoClip({ id: "a", start: 0, duration: 4 }),
			videoClip({ id: "b", start: 4, duration: 2 }),
		],
	});
	const splitTime = 2 * s;

	setup.command.execute({
		command: new FreezeFrameCommand({
			trackId: "main",
			elementId: "a",
			splitTime: mediaTimeFromSeconds({ seconds: 2 }),
			imageElement: stillElement({ ticks: 600_000 }),
		}),
	});

	const elements = setup.state.tracks.main.elements;
	const still = elements.find((element) => element.type === "image");
	const afterCut = elements.filter(
		(element) => element.type === "video" && element.startTime > splitTime,
	);

	expect(still?.duration).toBe(mediaTime({ ticks: 600_000 }));
	expect(
		afterCut.every((element) => element.startTime >= splitTime + 600_000),
	).toBe(true);
	expect(shape({ elements })).toEqual([
		[0, 240_000, "video"],
		[240_000, 600_000, "image"],
		[840_000, 240_000, "video"],
		[1_080_000, 240_000, "video"],
	]);
});

test("one undo restores the original clips exactly", () => {
	const setup = mount({
		elements: [
			videoClip({ id: "a", start: 0, duration: 4 }),
			videoClip({ id: "b", start: 4, duration: 2 }),
		],
	});
	const before = structuredClone(setup.state.tracks);

	setup.command.execute({
		command: new FreezeFrameCommand({
			trackId: "main",
			elementId: "a",
			splitTime: mediaTimeFromSeconds({ seconds: 2 }),
			imageElement: stillElement(),
		}),
	});

	setup.command.undo();

	expect(setup.state.tracks).toEqual(before);
});

test("the new still is selected", () => {
	const setup = mount({
		elements: [videoClip({ id: "a", start: 0, duration: 4 })],
	});

	const result = new FreezeFrameCommand({
		trackId: "main",
		elementId: "a",
		splitTime: mediaTimeFromSeconds({ seconds: 2 }),
		imageElement: stillElement(),
	}).execute();

	const still = setup.state.tracks.main.elements.find(
		(element) => element.type === "image",
	);

	expect(still).toBeDefined();
	expect(result?.selection?.selectedElements).toEqual([
		{ trackId: "main", elementId: still?.id ?? "" },
	]);
});
