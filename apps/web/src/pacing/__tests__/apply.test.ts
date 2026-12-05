import { afterEach, expect, spyOn, test } from "bun:test";
import { EditorCore } from "@/core";
import { fakeEditor, videoClip } from "@/editing/__tests__/fixtures";
import { buildPacingCommand } from "@/pacing/apply";
import type { SceneTracks, VideoElement } from "@/timeline";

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

test("recuts the track to the plan back to back, and one undo restores the originals", () => {
	const setup = mount({
		elements: [
			videoClip({ id: "a", start: 0, duration: 6 }),
			videoClip({ id: "b", start: 6, duration: 3 }),
		],
	});
	const before = structuredClone(setup.state.tracks);

	setup.command.execute({
		command: buildPacingCommand({
			editor: setup.editor,
			trackId: "main",
			plan: [
				{ clipId: "a", duration: 2 },
				{ clipId: "b", duration: 2.5 },
				{ clipId: "a", duration: 1.5 },
			],
		}),
	});

	const pieces = setup.state.tracks.main.elements;
	expect(
		pieces.map((piece) => [Number(piece.startTime), Number(piece.duration)]),
	).toEqual([
		[0, 2 * s],
		[2 * s, 2.5 * s],
		[4.5 * s, 1.5 * s],
	]);
	// Every piece is a copy of its own source clip, taken from that clip's start.
	expect(pieces.map((piece) => piece.mediaId)).toEqual([
		"media_a",
		"media_b",
		"media_a",
	]);

	setup.command.undo();

	expect(setup.state.tracks).toEqual(before);
});
