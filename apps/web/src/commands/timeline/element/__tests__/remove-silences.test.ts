import { afterEach, expect, spyOn, test } from "bun:test";
import { RemoveSilencesCommand } from "@/commands/timeline/element/remove-silences";
import { EditorCore } from "@/core";
import { fakeEditor, videoClip } from "@/editing/__tests__/fixtures";
import type { SceneTracks } from "@/timeline";

const s = 120_000;

/** "a" runs 0–10 s, "b" follows at 10–15 s on the same track. */
function tracks(): SceneTracks {
	return {
		main: {
			id: "main",
			name: "Main",
			type: "video",
			muted: false,
			hidden: false,
			elements: [
				videoClip({ id: "a", start: 0, duration: 10 }),
				videoClip({ id: "b", start: 10, duration: 5 }),
			],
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

const segments = (ranges: Array<[number, number]>) =>
	ranges.map(([start, end]) => ({ start, end }));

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

const run = ({
	keep,
	ripple,
	elementId = "a",
}: {
	keep: Array<[number, number]>;
	ripple: boolean;
	elementId?: string;
}) => {
	const setup = mount();
	setup.command.execute({
		command: new RemoveSilencesCommand({
			trackId: "main",
			elementId,
			keep: segments(keep),
			ripple,
		}),
	});
	return { ...setup, keep: segments(keep) };
};

test("keeps only the planned spans without moving anything when ripple is off", () => {
	const { editor } = run({
		keep: [
			[0, 2 * s],
			[3.5 * s, 10 * s],
		],
		ripple: false,
	});

	const elements = timing({ editor });
	expect(elements).toHaveLength(3);
	expect(elements).toEqual([
		[0, 2 * s],
		[3.5 * s, 6.5 * s],
		[10 * s, 5 * s],
	]);
});

test("ripple closes the removed gap on the same track only", () => {
	const { editor } = run({
		keep: [
			[0, 2 * s],
			[3.5 * s, 10 * s],
		],
		ripple: true,
	});

	const elements = timing({ editor });
	expect(elements).toHaveLength(3);
	expect(elements).toEqual([
		[0, 2 * s],
		[2 * s, 6.5 * s],
		[8.5 * s, 5 * s],
	]);
});

test("trims both ends and shifts the remaining piece and its follower left", () => {
	const { editor } = run({ keep: [[1 * s, 9 * s]], ripple: true });

	const elements = timing({ editor });
	expect(elements).toHaveLength(2);
	expect(elements).toEqual([
		[0, 8 * s],
		[8 * s, 5 * s],
	]);
});

test("an empty keep list deletes the clip and ripple pulls the follower to the start", () => {
	const { editor } = run({ keep: [], ripple: true });

	const elements = timing({ editor });
	expect(elements).toHaveLength(1);
	expect(elements).toEqual([[0, 5 * s]]);
});

test("undo restores the original tracks and redo reproduces the edit for every case", () => {
	// Split pieces get fresh ids on each run, so redo is compared by shape (name and timing).
	const shape = ({ editor }: { editor: ReturnType<typeof mount>["editor"] }) =>
		editor.scenes
			.getActiveScene()
			.tracks.main.elements.map((element) => [
				element.name,
				element.startTime,
				element.duration,
			]);

	const cases: Array<{ keep: Array<[number, number]>; ripple: boolean }> = [
		{
			keep: [
				[0, 2 * s],
				[3.5 * s, 10 * s],
			],
			ripple: false,
		},
		{
			keep: [
				[0, 2 * s],
				[3.5 * s, 10 * s],
			],
			ripple: true,
		},
		{ keep: [[1 * s, 9 * s]], ripple: true },
		{ keep: [], ripple: true },
	];

	for (const scenario of cases) {
		const setup = mount();
		const before = structuredClone(setup.state.tracks);

		setup.command.execute({
			command: new RemoveSilencesCommand({
				trackId: "main",
				elementId: "a",
				keep: segments(scenario.keep),
				ripple: scenario.ripple,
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
	const { state } = run({
		keep: [[0, 2 * s]],
		ripple: true,
		elementId: "nope",
	});
	expect(state.tracks).toEqual(tracks());
});

test("the caller's keep array is not mutated and out-of-clip segments are clamped", () => {
	const setup = mount();
	const keep = [
		{ start: 10 * s, end: 4 * s },
		{ start: -5 * s, end: 2 * s },
	];
	const snapshot = structuredClone(keep);

	setup.command.execute({
		command: new RemoveSilencesCommand({
			trackId: "main",
			elementId: "a",
			keep,
			ripple: true,
		}),
	});

	expect(keep).toEqual(snapshot);
	// Only [0, 2 s] survives; the reversed segment is dropped and the negative
	// one is clamped to the clip start.
	expect(timing({ editor: setup.editor })).toEqual([
		[0, 2 * s],
		[2 * s, 5 * s],
	]);
});
