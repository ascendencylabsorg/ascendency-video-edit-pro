import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { EditorCore } from "@/core";
import { fakeEditor, videoClip } from "@/editing/__tests__/fixtures";
import type { TProjectSettings } from "@/project/types";
import type { Highlight } from "@/shorts";
import type { SceneTracks } from "@/timeline";
import type { TranscriptionWord } from "@/transcription/types";
import { WORD_CUT_DEFAULTS } from "..";
import { buildShortCommand } from "@/shorts";

const TICKS_PER_SECOND = 120_000;

function tracksWithClip({ duration }: { duration: number }): SceneTracks {
	return {
		main: {
			id: "main",
			name: "Main",
			type: "video",
			muted: false,
			hidden: false,
			elements: [videoClip({ id: "clip", start: 0, duration })],
		},
		overlay: [],
		audio: [],
	};
}

/** One word a second: the whole clip is spoken, so a span of words is a span of time. */
function wordsOver({ count }: { count: number }): TranscriptionWord[] {
	return Array.from({ length: count }, (_, index) => ({
		text: ` word${index}`,
		start: index,
		end: index + 1,
	}));
}

function settingsWith({
	canvasSize,
}: {
	canvasSize: { width: number; height: number };
}): TProjectSettings {
	return {
		fps: { numerator: 30, denominator: 1 },
		canvasSize,
		background: { type: "color", color: "#000000" },
	};
}

/** How long the main track runs, in seconds. */
function timelineSeconds({ tracks }: { tracks: SceneTracks }): number {
	const end = Math.max(
		...tracks.main.elements.map(
			(element) => element.startTime + element.duration,
		),
	);
	return end / TICKS_PER_SECOND;
}

/** Words 10 to 19: the middle ten seconds of the thirty-second clip. */
const highlight = (): Highlight => ({
	start: 10,
	end: 20,
	firstWordIndex: 10,
	lastWordIndex: 19,
	text: " word10 word11",
	score: 1.5,
});

let restore: (() => void) | null = null;

afterEach(() => {
	restore?.();
	restore = null;
});

function mount({
	canvasSize,
}: {
	canvasSize: { width: number; height: number };
}) {
	const setup = fakeEditor({ tracks: tracksWithClip({ duration: 30 }) });
	setup.state.project.settings = settingsWith({ canvasSize });
	const spy = spyOn(EditorCore, "getInstance").mockReturnValue(setup.editor);
	restore = () => spy.mockRestore();
	return setup;
}

describe("buildShortCommand", () => {
	test("cuts to the highlight and makes the canvas upright, and one undo puts both back", () => {
		const setup = mount({ canvasSize: { width: 1920, height: 1080 } });
		const original = structuredClone(setup.state.tracks);
		const words = wordsOver({ count: 30 });

		setup.command.execute({
			command: buildShortCommand({
				highlight: highlight(),
				words,
				clip: setup.state.tracks.main.elements[0],
				trackId: "main",
				fps: setup.state.project.settings.fps,
				canvas: setup.state.project.settings.canvasSize,
			}),
		});

		expect(setup.state.project.settings.canvasSize).toEqual({
			width: 1080,
			height: 1920,
		});

		// The cut pads each kept edge by 40 ms so no breath is lost, then snaps
		// to a frame: the timeline is the highlight, not the thirty seconds.
		const cut = timelineSeconds({ tracks: setup.state.tracks });
		expect(cut).toBeLessThanOrEqual(
			10 + 2 * WORD_CUT_DEFAULTS.padSeconds + 1 / 30,
		);
		expect(cut).toBeLessThan(30);

		// The cut and the canvas are one history entry: one undo restores both.
		expect(setup.command.getHistory()).toHaveLength(1);

		setup.command.undo();

		expect(setup.state.project.settings.canvasSize).toEqual({
			width: 1920,
			height: 1080,
		});
		expect(setup.state.tracks).toEqual(original);
		expect(timelineSeconds({ tracks: setup.state.tracks })).toBe(30);
	});

	test("leaves an upright canvas alone and only cuts", () => {
		const setup = mount({ canvasSize: { width: 1080, height: 1920 } });
		const words = wordsOver({ count: 30 });

		setup.command.execute({
			command: buildShortCommand({
				highlight: highlight(),
				words,
				clip: setup.state.tracks.main.elements[0],
				trackId: "main",
				fps: setup.state.project.settings.fps,
				canvas: setup.state.project.settings.canvasSize,
			}),
		});

		expect(setup.state.project.settings.canvasSize).toEqual({
			width: 1080,
			height: 1920,
		});
		expect(timelineSeconds({ tracks: setup.state.tracks })).toBeLessThan(30);
	});
});
