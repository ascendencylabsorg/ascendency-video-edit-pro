import { afterEach, expect, spyOn, test } from "bun:test";
import { ExtendShotCommand } from "@/commands/timeline/element/extend-shot";
import { EditorCore } from "@/core";
import { fakeEditor, title, videoClip } from "@/editing/__tests__/fixtures";
import type { SceneTracks, TextElement, VideoElement } from "@/timeline";
import { buildElementFromMedia } from "@/timeline/element-utils";
import { mediaTime } from "@/wasm";

function tracksFor({
	elements,
	overlayElements = [],
}: {
	elements: VideoElement[];
	overlayElements?: TextElement[];
}): SceneTracks {
	return {
		main: {
			id: "main",
			name: "Main",
			type: "video",
			muted: false,
			hidden: false,
			elements,
		},
		overlay: [
			{
				id: "text",
				name: "Text",
				type: "text",
				hidden: false,
				elements: overlayElements,
			},
		],
		audio: [],
	};
}

let restore: (() => void) | null = null;

afterEach(() => {
	restore?.();
	restore = null;
});

function mount({
	elements,
	overlayElements,
}: {
	elements: VideoElement[];
	overlayElements?: TextElement[];
}) {
	const setup = fakeEditor({
		tracks: tracksFor({ elements, overlayElements }),
	});
	const spy = spyOn(EditorCore, "getInstance").mockReturnValue(setup.editor);
	restore = () => spy.mockRestore();
	return setup;
}

function stillElement({ ticks = 240_000 }: { ticks?: number } = {}) {
	return buildElementFromMedia({
		mediaId: "media_still",
		mediaType: "image",
		name: "Extend",
		duration: mediaTime({ ticks }),
		startTime: mediaTime({ ticks: 0 }),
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

test("the last frame is held straight after the clip and the rest ripples right", () => {
	const setup = mount({
		elements: [
			videoClip({ id: "a", start: 0, duration: 5 }),
			videoClip({ id: "b", start: 5, duration: 2.5 }),
		],
	});

	setup.command.execute({
		command: new ExtendShotCommand({
			trackId: "main",
			elementId: "a",
			imageElement: stillElement(),
		}),
	});

	const elements = setup.state.tracks.main.elements;

	expect(shape({ elements })).toEqual([
		[0, 600_000, "video"],
		[600_000, 240_000, "image"],
		[840_000, 300_000, "video"],
	]);
	expect(elements[2]?.id).toBe("b");
});

test("other tracks are left alone", () => {
	const setup = mount({
		elements: [
			videoClip({ id: "a", start: 0, duration: 5 }),
			videoClip({ id: "b", start: 5, duration: 2.5 }),
		],
		overlayElements: [title({ id: "t", start: 0, duration: 3, content: "Hi" })],
	});
	const overlayBefore = structuredClone(setup.state.tracks.overlay);

	setup.command.execute({
		command: new ExtendShotCommand({
			trackId: "main",
			elementId: "a",
			imageElement: stillElement(),
		}),
	});

	expect(setup.state.tracks.overlay).toEqual(overlayBefore);
});

test("one undo restores the whole scene exactly", () => {
	const setup = mount({
		elements: [
			videoClip({ id: "a", start: 0, duration: 5 }),
			videoClip({ id: "b", start: 5, duration: 2.5 }),
		],
		overlayElements: [title({ id: "t", start: 0, duration: 3, content: "Hi" })],
	});
	const before = structuredClone(setup.state.tracks);

	setup.command.execute({
		command: new ExtendShotCommand({
			trackId: "main",
			elementId: "a",
			imageElement: stillElement(),
		}),
	});

	setup.command.undo();

	expect(setup.state.tracks).toEqual(before);
});

test("the new still is selected", () => {
	const setup = mount({
		elements: [videoClip({ id: "a", start: 0, duration: 5 })],
	});

	const result = new ExtendShotCommand({
		trackId: "main",
		elementId: "a",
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

test("a still of 3 s matches the Freeze length chooser's default", () => {
	const setup = mount({
		elements: [videoClip({ id: "a", start: 0, duration: 5 })],
	});

	setup.command.execute({
		command: new ExtendShotCommand({
			trackId: "main",
			elementId: "a",
			imageElement: stillElement({ ticks: 360_000 }),
		}),
	});

	const still = setup.state.tracks.main.elements[1];

	expect(still?.startTime).toBe(mediaTime({ ticks: 600_000 }));
	expect(still?.duration).toBe(mediaTime({ ticks: 360_000 }));
});
