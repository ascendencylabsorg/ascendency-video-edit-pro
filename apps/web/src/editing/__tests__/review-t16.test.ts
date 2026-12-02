/**
 * Regression tests for Codex's eighth review (T16, 1 Dec 2026) at bdb1b084: the colour picker recording one choice
 * twice (Enter then blur), a stale failed save removing media that a later redo saved, and one failing clean-up step
 * stopping the storage delete of removed media. The first two are upstream behaviours fixed here.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { EditorCore } from "@/core";
import { AddMediaAssetCommand } from "@/commands/media/add-media-asset";
import { RemoveMediaAssetCommand } from "@/commands/media/remove-media-asset";
import { ProjectManager } from "@/core/managers/project-manager";
import { createBackgroundColourSession } from "@/project/background-colour-session";
import type { TProject } from "@/project/types";
import type { MediaAsset } from "@/media/types";
import { storageService } from "@/services/storage/service";
import { videoCache } from "@/services/video-cache/service";
import { fakeEditor } from "./fixtures";

afterEach(() => EditorCore.reset());

function setUp() {
	const setup = fakeEditor();
	Object.assign(EditorCore, { instance: setup.editor });
	return setup;
}

describe("T16 review regressions", () => {
	test("one colour chosen and confirmed with Enter (which also blurs) is one undo step", async () => {
		const { editor, command, state } = setUp();
		const manager = new ProjectManager(editor);
		manager.setActiveProject({ project: { ...state.project, settings: { ...state.project.settings, background: { type: "color", color: "#000000" } } } as TProject });
		Object.assign(editor, { project: manager });
		const session = createBackgroundColourSession({ project: manager });
		await session.preview("#ffffff");
		await session.commit("#ffffff");
		await session.commit("#ffffff");
		command.undo();
		expect(manager.getActive().settings.background).toEqual({ type: "color", color: "#000000" });
		expect(command.canUndo()).toBe(false);
	});

	test("a stale failed save cannot remove media that a later redo saved successfully", async () => {
		const { editor, command } = setUp();
		Object.assign(editor.project, { ratchetFpsForImportedMedia: () => null });
		const settle: Array<{ resolve: () => void; reject: (error: Error) => void }> = [];
		const original = storageService.saveMediaAsset.bind(storageService);
		storageService.saveMediaAsset = () => new Promise<void>((resolve, reject) => settle.push({ resolve, reject }));
		const quiet = console.error;
		console.error = () => {};
		try {
			command.execute({ command: new AddMediaAssetCommand({ projectId: "project_1", asset: { name: "a.mp4", type: "video", file: new File([], "a.mp4") } }) });
			command.undo();
			command.redo();
			settle[1].resolve();
			settle[0].reject(new Error("old attempt failed"));
			await Bun.sleep(5);
		} finally {
			storageService.saveMediaAsset = original;
			console.error = quiet;
		}
		expect(settle.length).toBe(2);
		expect(editor.media.getAssets().length).toBe(1);
	});

	test("a cache that fails while removing media does not stop the storage delete", () => {
		const { editor, command } = setUp();
		const asset: MediaAsset = { id: "unused", name: "unused.mp4", type: "video", file: new File([], "unused.mp4") };
		editor.media.setAssets({ assets: [asset] });
		const deleted: string[] = [];
		const original = { remove: storageService.deleteMediaAsset.bind(storageService), clear: videoCache.clearVideo.bind(videoCache) };
		storageService.deleteMediaAsset = ({ id }) => {
			deleted.push(id);
			return Promise.resolve();
		};
		videoCache.clearVideo = () => {
			throw new Error("cache");
		};
		const quiet = console.error;
		console.error = () => {};
		try {
			command.execute({ command: new RemoveMediaAssetCommand({ projectId: "project_1", assetId: "unused" }) });
		} finally {
			storageService.deleteMediaAsset = original.remove;
			videoCache.clearVideo = original.clear;
			console.error = quiet;
		}
		expect(deleted).toEqual(["unused"]);
		expect(command.canUndo()).toBe(true);
	});
});
