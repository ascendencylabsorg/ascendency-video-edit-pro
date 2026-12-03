import { describe, expect, test } from "bun:test";
import { buildProjectContext } from "@/ai/context";
import { fakeEditor, sampleTracks, title } from "@/editing/__tests__/fixtures";
import type { SceneTracks } from "@/timeline/types";
import { mediaTimeFromSeconds } from "@/wasm";

describe("agent project context", () => {
	test("exposes real canvas dimensions, all-track duration, timings and empty text tracks", () => {
		const initial = sampleTracks();
		const tracks: SceneTracks = {
			...initial,
			overlay: [
				...initial.overlay,
				{ id: "empty-text", name: "Next captions", type: "text", hidden: true, elements: [] },
				{
					id: "late-text", name: "Outro text", type: "text", hidden: false,
					elements: [title({ id: "outro", start: 13, duration: 2, content: "Keep going" })],
				},
			],
			audio: [{
				id: "music-track", name: "Music", type: "audio", muted: false,
				elements: [{
					id: "music", name: "Music", type: "audio", sourceType: "upload", mediaId: "media_music",
					startTime: mediaTimeFromSeconds({ seconds: 0.25 }),
					duration: mediaTimeFromSeconds({ seconds: 20 }),
					trimStart: mediaTimeFromSeconds({ seconds: 0 }),
					trimEnd: mediaTimeFromSeconds({ seconds: 0 }),
					params: { volume: 0 },
				}],
			}],
		};
		const { editor, state, gateway } = fakeEditor({ tracks });
		state.project = {
			...state.project,
			settings: { fps: { numerator: 30, denominator: 1 }, canvasSize: { width: 1080, height: 1920 }, background: { type: "color", color: "#000000" } },
		};

		const context = buildProjectContext({ editor });
		expect(context.projectId).toBe("project_1");
		expect(context.revisionId).toBe(gateway.currentRevision());
		expect(context.canvasSize).toEqual({ width: 1080, height: 1920 });
		expect(context.durationSeconds).toBe(20.25);
		expect(context.textTracks).toEqual([
			{ id: "text", name: "Text", hidden: false, elementIds: ["t"] },
			{ id: "empty-text", name: "Next captions", hidden: true, elementIds: [] },
			{ id: "late-text", name: "Outro text", hidden: false, elementIds: ["outro"] },
		]);
		expect(context.elements.find((element) => element.elementId === "outro")).toMatchObject({ startSeconds: 13, durationSeconds: 2, trackId: "late-text" });
		expect(context.elements.find((element) => element.elementId === "music")).toMatchObject({ startSeconds: 0.25, durationSeconds: 20, type: "audio" });
		expect(context.operations).toEqual(["apply_look", "remove_look", "set_params", "cut_range", "move_range", "insert_text", "punch_in", "insert_media", "duck_music"]);
		expect(context.audioTracks).toEqual([{ id: "music-track", name: "Music", muted: false, elementIds: ["music"] }]);
		expect(context.library.some((item) => item.id === "pop-text")).toBe(true);
		expect(context.mediaAssets).toEqual([]);
		context.canvasSize.height = 1;
		context.textTracks[0].elementIds.push("not-in-project");
		expect(state.project.settings.canvasSize.height).toBe(1920);
		expect(state.tracks.overlay[0].elements.map((element) => element.id)).toEqual(["t"]);
	});

	test("an empty scene has zero duration and retains its available text track", () => {
		const initial = sampleTracks();
		const tracks: SceneTracks = {
			main: { ...initial.main, elements: [] },
			overlay: [{ id: "captions", name: "Captions", type: "text", hidden: false, elements: [] }],
			audio: [],
		};
		const { editor, state } = fakeEditor({ tracks });
		state.project = { ...state.project, settings: { ...state.project.settings, canvasSize: { width: 1920, height: 1080 } } };
		const context = buildProjectContext({ editor });
		expect(context.durationSeconds).toBe(0);
		expect(context.canvasSize).toEqual({ width: 1920, height: 1080 });
		expect(context.textTracks).toEqual([{ id: "captions", name: "Captions", hidden: false, elementIds: [] }]);
		expect(context.elements).toEqual([]);
	});
});
