/**
 * Regression tests for Codex's seventh review (T15, 1 Dec 2026) at 1f85e706: first-clip undo leaving a settings field
 * that was absent before, a throwing post-commit effect or clean-up step losing history, a failed save leaving a
 * protected clip pointing at removed media, and the background colour undoing to the previewed colour.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { EditorCore } from "@/core";
import { Command } from "@/commands/base-command";
import type { CommandResult } from "@/commands/base-command";
import { AddMediaAssetCommand } from "@/commands/media/add-media-asset";
import { InsertElementCommand } from "@/commands/timeline/element/insert-element";
import { ProjectManager } from "@/core/managers/project-manager";
import { createBackgroundColourSession } from "@/project/background-colour-session";
import type { TProject } from "@/project/types";
import { storageService } from "@/services/storage/service";
import { buildElementFromMedia } from "@/timeline/element-utils";
import { mediaTimeFromSeconds } from "@/wasm";
import type { SceneTracks } from "@/timeline/types";
import { fakeEditor, protect, videoClip } from "./fixtures";

afterEach(() => EditorCore.reset());

function setUp({ tracks }: { tracks?: SceneTracks } = {}) {
	const setup = fakeEditor({ tracks });
	Object.assign(EditorCore, { instance: setup.editor });
	return setup;
}

/** Renames the active scene, registering post-commit effects and rollback clean-ups as it goes. */
class Instrumented extends Command {
	constructor(
		private readonly options: { effects?: Array<() => void>; compensations?: Array<() => void>; refuseUndo?: boolean },
	) {
		super();
	}
	execute(): CommandResult | undefined {
		const editor = EditorCore.getInstance();
		const scene = editor.scenes.getActiveScene();
		editor.scenes.setScenes({ scenes: editor.scenes.getScenes().map((s) => (s.id === scene.id ? { ...s, name: "changed" } : s)) });
		for (const effect of this.options.effects ?? []) editor.command.afterCommit(effect);
		return undefined;
	}
	undo(): void {
		const editor = EditorCore.getInstance();
		for (const compensation of this.options.compensations ?? []) editor.command.onRollback(compensation);
		if (this.options.refuseUndo) {
			const tracks = editor.scenes.getActiveScene().tracks;
			editor.timeline.updateTracks({ ...tracks, main: { ...tracks.main, elements: [] } });
		}
	}
}

describe("T15 review regressions", () => {
	test("a throwing post-commit effect neither stops the others nor loses the undo entry", () => {
		const { editor, command } = setUp();
		const ran: string[] = [];
		const quiet = console.error;
		console.error = () => {};
		try {
			command.execute({
				command: new Instrumented({
					effects: [
						() => {
							throw new Error("cache");
						},
						() => ran.push("second"),
					],
				}),
			});
		} finally {
			console.error = quiet;
		}
		expect(ran).toEqual(["second"]);
		expect(editor.scenes.getActiveScene().name).toBe("changed");
		expect(command.canUndo()).toBe(true);
	});

	test("a throwing clean-up step after a refused undo neither stops the others nor loses the undo entry", () => {
		const { command } = setUp();
		const ran: string[] = [];
		command.execute({
			command: new Instrumented({
				refuseUndo: true,
				compensations: [
					() => {
						throw new Error("cleanup");
					},
					() => ran.push("second"),
				],
			}),
		});
		const quiet = console.error;
		console.error = () => {};
		try {
			command.undo();
		} finally {
			console.error = quiet;
		}
		expect(ran).toEqual(["second"]);
		expect(command.canUndo()).toBe(true);
	});

	test("if a save fails while a protected clip uses the media, the media is kept so nothing points at a missing file", async () => {
		const { editor, command } = setUp();
		Object.assign(editor.project, { ratchetFpsForImportedMedia: () => null });
		let fail: (error: Error) => void = () => {};
		const original = storageService.saveMediaAsset.bind(storageService);
		storageService.saveMediaAsset = () => new Promise<void>((_, reject) => (fail = reject));
		const quiet = console.error;
		console.error = () => {};
		try {
			const add = new AddMediaAssetCommand({ projectId: "project_1", asset: { name: "end.mp4", type: "video", file: new File([], "end.mp4") } });
			command.execute({ command: add });
			const tracks = editor.scenes.getActiveScene().tracks;
			const ending = { ...videoClip({ id: "new-ending", start: 12, duration: 2 }), mediaId: add.getAssetId(), protection: protect("ending") };
			editor.scenes.updateSceneTracks({
				tracks: { ...tracks, main: { ...tracks.main, elements: [...tracks.main.elements.map((e) => ({ ...e, protection: undefined })), ending] } },
				allowProtectionChange: true,
			});
			fail(new Error("disk full"));
			await Bun.sleep(5);
		} finally {
			storageService.saveMediaAsset = original;
			console.error = quiet;
		}
		const users = editor.scenes.getActiveScene().tracks.main.elements.filter((element) => element.id === "new-ending");
		expect(users.length).toBe(1);
		expect(editor.media.getAssets().length).toBe(1);
	});

	test("undoing the first clip restores the exact settings, including fields that were absent before", () => {
		const empty: SceneTracks = { main: { id: "main", name: "Main", type: "video", muted: false, hidden: false, elements: [] }, overlay: [], audio: [] };
		const { editor, command, state } = setUp({ tracks: empty });
		const before = { ...state.project.settings, canvasSize: { width: 640, height: 480 }, fps: { numerator: 30, denominator: 1 } };
		state.project = { ...state.project, settings: before } as TProject;
		editor.media.setAssets({ assets: [{ id: "m1", name: "m1.mp4", type: "video", width: 1920, height: 1080, fps: 60, file: new File([], "m1.mp4") }] });
		Object.assign(editor.project, {
			updateSettings: ({ settings }: { settings: Partial<TProject["settings"]> }) => {
				state.project = { ...state.project, settings: { ...state.project.settings, ...settings } };
				return Promise.resolve();
			},
		});
		const element = buildElementFromMedia({ mediaId: "m1", mediaType: "video", name: "m1", duration: mediaTimeFromSeconds({ seconds: 2 }), startTime: mediaTimeFromSeconds({ seconds: 0 }) });
		command.execute({ command: new InsertElementCommand({ element, placement: { mode: "auto", trackType: "video" } }) });
		expect(state.project.settings.canvasSize).toEqual({ width: 1920, height: 1080 });
		command.undo();
		expect(state.project.settings).toBe(before);
		expect("originalCanvasSize" in state.project.settings && state.project.settings.originalCanvasSize).toBeFalsy();
	});

	test("a previewed then committed background colour undoes to the colour from before the preview", async () => {
		const { editor, command, state } = setUp();
		const manager = new ProjectManager(editor);
		manager.setActiveProject({ project: { ...state.project, settings: { ...state.project.settings, background: { type: "color", color: "#000000" } } } as TProject });
		Object.assign(editor, { project: manager });
		const session = createBackgroundColourSession({ project: manager });
		await session.preview("#888888");
		await session.preview("#ffffff");
		await session.commit("#ffffff");
		expect(manager.getActive().settings.background).toEqual({ type: "color", color: "#ffffff" });
		command.undo();
		expect(manager.getActive().settings.background).toEqual({ type: "color", color: "#000000" });
	});
});
