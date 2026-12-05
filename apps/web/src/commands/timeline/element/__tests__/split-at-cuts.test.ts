import { afterEach, expect, spyOn, test } from "bun:test";
import { SplitAtCutsCommand } from "@/commands/timeline/element/split-at-cuts";
import { EditorCore } from "@/core";
import { fakeEditor, videoClip } from "@/editing/__tests__/fixtures";
import type { SceneTracks, VideoElement } from "@/timeline";
import { mediaTimeFromSeconds } from "@/wasm";

const s = 120_000;
const fps30 = { numerator: 30, denominator: 1 };

function clip({
	id = "a",
	start,
	duration,
	trimStart = 0,
	rate,
}: {
	id?: string;
	start: number;
	duration: number;
	trimStart?: number;
	rate?: number;
}): VideoElement {
	return {
		...videoClip({ id, start, duration }),
		trimStart: mediaTimeFromSeconds({ seconds: trimStart }),
		...(rate !== undefined ? { retime: { rate } } : {}),
	};
}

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

function run({
	elements,
	cuts,
	elementId = "a",
}: {
	elements: VideoElement[];
	cuts: number[];
	elementId?: string;
}) {
	const setup = mount({ elements });
	const command = new SplitAtCutsCommand({
		trackId: "main",
		elementId,
		cutSeconds: cuts,
		fps: fps30,
	});
	setup.command.execute({ command });
	return { ...setup, command };
}

const timing = ({
	editor,
}: {
	editor: ReturnType<typeof mount>["editor"];
}): number[][] =>
	editor.scenes
		.getActiveScene()
		.tracks.main.elements.map((element) => [
			element.startTime,
			element.duration,
		]);

const ids = ({ editor }: { editor: ReturnType<typeof mount>["editor"] }) =>
	editor.scenes
		.getActiveScene()
		.tracks.main.elements.map((element) => element.id);

test("splits a 6 s clip into three 2 s pieces at each cut", () => {
	const { editor, command } = run({
		elements: [clip({ start: 0, duration: 6 })],
		cuts: [2, 4],
	});

	expect(timing({ editor })).toEqual([
		[0, 2 * s],
		[2 * s, 2 * s],
		[4 * s, 2 * s],
	]);

	const pieces = command.getPieceIds();
	expect(pieces).toHaveLength(3);
	expect(pieces[0]).toBe("a");
	expect(pieces).toEqual(ids({ editor }));
});

test("maps source seconds through the clip's start time and trim start", () => {
	const { editor } = run({
		elements: [clip({ start: 10, duration: 6, trimStart: 1 })],
		cuts: [3],
	});

	// Source second 3 sits at 10 s + (3 - 1) = 12 s on the timeline.
	expect(timing({ editor })).toEqual([
		[10 * s, 2 * s],
		[12 * s, 4 * s],
	]);
});

test("maps source seconds through the retime rate", () => {
	const { editor } = run({
		elements: [clip({ start: 0, duration: 6, rate: 2 })],
		cuts: [4],
	});

	// Played at 2x, source second 4 lands 2 s into the clip.
	expect(timing({ editor })).toEqual([
		[0, 2 * s],
		[2 * s, 4 * s],
	]);
});

test("cuts outside the clip, at its ends, within a frame of an end, and duplicates are ignored", () => {
	const { editor, command } = run({
		elements: [clip({ start: 0, duration: 6 })],
		cuts: [-1, 0, 0.01, 6, 5.99, 8, 2, 2],
	});

	expect(timing({ editor })).toEqual([
		[0, 2 * s],
		[2 * s, 4 * s],
	]);
	expect(command.getPieceIds()).toHaveLength(2);
});

test("a cut just inside half a frame of 2 s snaps to 2 s on the frame grid", () => {
	const { editor } = run({
		elements: [clip({ start: 0, duration: 6 })],
		cuts: [2.0166],
	});

	expect(timing({ editor })).toEqual([
		[0, 2 * s],
		[2 * s, 4 * s],
	]);
});

test("undo restores the original tracks and redo reproduces the same pieces", () => {
	// Split pieces get fresh ids on each run, so redo is compared by shape.
	const shape = ({
		editor,
	}: {
		editor: ReturnType<typeof mount>["editor"];
	}) =>
		editor.scenes
			.getActiveScene()
			.tracks.main.elements.map((element) => [
				element.name,
				element.startTime,
				element.duration,
			]);

	const cases: Array<{ elements: VideoElement[]; cuts: number[] }> = [
		{ elements: [clip({ start: 0, duration: 6 })], cuts: [2, 4] },
		{ elements: [clip({ start: 10, duration: 6, trimStart: 1 })], cuts: [3] },
		{ elements: [clip({ start: 0, duration: 6, rate: 2 })], cuts: [4] },
	];

	for (const scenario of cases) {
		const setup = mount({ elements: scenario.elements });
		const before = structuredClone(setup.state.tracks);

		setup.command.execute({
			command: new SplitAtCutsCommand({
				trackId: "main",
				elementId: "a",
				cutSeconds: scenario.cuts,
				fps: fps30,
			}),
		});
		const after = shape({ editor: setup.editor });

		setup.command.undo();
		expect(setup.state.tracks).toEqual(before);

		setup.command.redo();
		expect(shape({ editor: setup.editor })).toEqual(after);
	}
});

test("an unknown element leaves the tracks untouched", () => {
	const elements = [clip({ start: 0, duration: 6 })];
	const { state, command } = run({ elements, cuts: [2], elementId: "nope" });

	expect(state.tracks).toEqual(tracksFor({ elements }));
	expect(command.getPieceIds()).toEqual([]);
});

test("the caller's cutSeconds array is not mutated", () => {
	const cuts = [4, 2];
	const snapshot = structuredClone(cuts);

	const { editor, command } = run({
		elements: [clip({ start: 0, duration: 6 })],
		cuts,
	});

	expect(cuts).toEqual(snapshot);
	expect(command.getPieceIds()).toHaveLength(3);
	expect(timing({ editor })).toEqual([
		[0, 2 * s],
		[2 * s, 2 * s],
		[4 * s, 2 * s],
	]);
});
