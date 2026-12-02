/**
 * Regression tests for Codex's merge-gate review (T17, 2 Dec 2026) at 47d00fdb, using the real call sequences it found:
 * the colour picker's Enter (preview, commit, then preview, commit again on blur), and an old import-save failure
 * removing media that undoing its removal had restored.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { EditorCore } from "@/core";
import { AddMediaAssetCommand } from "@/commands/media/add-media-asset";
import { RemoveMediaAssetCommand } from "@/commands/media/remove-media-asset";
import { ProjectManager } from "@/core/managers/project-manager";
import { createBackgroundColourSession } from "@/project/background-colour-session";
import type { TProject } from "@/project/types";
import { storageService } from "@/services/storage/service";
import { fakeEditor } from "./fixtures";

afterEach(() => EditorCore.reset());

function setUp() {
	const setup = fakeEditor();
	Object.assign(EditorCore, { instance: setup.editor });
	return setup;
}

describe("T17 merge-gate regressions", () => {
	test("Enter in the colour picker (preview, commit, then preview, commit on blur) is one undo step", async () => {
		const { editor, command, state } = setUp();
		const manager = new ProjectManager(editor);
		manager.setActiveProject({ project: { ...state.project, settings: { ...state.project.settings, background: { type: "color", color: "#000000" } } } as TProject });
		Object.assign(editor, { project: manager });
		const session = createBackgroundColourSession({ project: manager });
		await session.preview("#ffffff");
		await session.commit("#ffffff");
		await session.preview("#ffffff");
		await session.commit("#ffffff");
		expect(manager.getActive().settings.background).toEqual({ type: "color", color: "#ffffff" });
		command.undo();
		expect(manager.getActive().settings.background).toEqual({ type: "color", color: "#000000" });
		expect(command.canUndo()).toBe(false);
	});

	test("a previewed colour that is put back before committing leaves no undo step", async () => {
		const { editor, command, state } = setUp();
		const manager = new ProjectManager(editor);
		manager.setActiveProject({ project: { ...state.project, settings: { ...state.project.settings, background: { type: "color", color: "#000000" } } } as TProject });
		Object.assign(editor, { project: manager });
		const session = createBackgroundColourSession({ project: manager });
		await session.preview("#ff0000");
		await session.commit("#000000");
		expect(manager.getActive().settings.background).toEqual({ type: "color", color: "#000000" });
		expect(command.canUndo()).toBe(false);
	});

	test("an old import-save failure cannot remove media restored by undoing its removal", async () => {
		const { editor, command } = setUp();
		Object.assign(editor.project, { ratchetFpsForImportedMedia: () => null });
		const settle: Array<{ resolve: () => void; reject: (error: Error) => void }> = [];
		const original = { save: storageService.saveMediaAsset.bind(storageService), remove: storageService.deleteMediaAsset.bind(storageService) };
		storageService.saveMediaAsset = () => new Promise<void>((resolve, reject) => settle.push({ resolve, reject }));
		storageService.deleteMediaAsset = () => Promise.resolve();
		const quiet = console.error;
		console.error = () => {};
		try {
			const add = new AddMediaAssetCommand({ projectId: "project_1", asset: { name: "a.mp4", type: "video", file: new File([], "a.mp4") } });
			command.execute({ command: add });
			command.execute({ command: new RemoveMediaAssetCommand({ projectId: "project_1", assetId: add.getAssetId() }) });
			command.undo();
			settle[1].resolve();
			settle[0].reject(new Error("import save failed"));
			await Bun.sleep(5);
		} finally {
			storageService.saveMediaAsset = original.save;
			storageService.deleteMediaAsset = original.remove;
			console.error = quiet;
		}
		expect(settle.length).toBe(2);
		expect(editor.media.getAssets().length).toBe(1);
	});

	test("the real picker does not wait: preview, commit, preview, commit fired together is still one undo step", async () => {
		const { editor, command, state } = setUp();
		const manager = new ProjectManager(editor);
		manager.setActiveProject({ project: { ...state.project, settings: { ...state.project.settings, background: { type: "color", color: "#000000" } } } as TProject });
		Object.assign(editor, { project: manager });
		const session = createBackgroundColourSession({ project: manager });
		void session.preview("#ffffff");
		void session.commit("#ffffff");
		void session.preview("#ffffff");
		await session.commit("#ffffff");
		expect(manager.getActive().settings.background).toEqual({ type: "color", color: "#ffffff" });
		command.undo();
		expect(manager.getActive().settings.background).toEqual({ type: "color", color: "#000000" });
		expect(command.canUndo()).toBe(false);
	});

	test("a preview left uncommitted does not become the undo target after the background is changed another way", async () => {
		const { editor, command, state } = setUp();
		const manager = new ProjectManager(editor);
		manager.setActiveProject({ project: { ...state.project, settings: { ...state.project.settings, background: { type: "color", color: "#000000" } } } as TProject });
		Object.assign(editor, { project: manager });
		const session = createBackgroundColourSession({ project: manager });
		await session.preview("#ff0000");
		await manager.updateSettings({ settings: { background: { type: "blur", blurIntensity: 8 } } });
		await session.commit("#00ff00");
		command.undo();
		expect(manager.getActive().settings.background).toEqual({ type: "blur", blurIntensity: 8 });
	});
});
