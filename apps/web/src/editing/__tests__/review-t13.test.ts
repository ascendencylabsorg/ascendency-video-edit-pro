/**
 * Regression tests for the routes Codex's fifth review (T13, 1 Dec 2026) used at fb622b10: irreversible media effects
 * escaping a refused change, nested commands owning history, media removal leaving clips in other scenes, and narration
 * controls not cancelling a pending tour advance.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { EditorCore } from "@/core";
import { BatchCommand } from "@/commands/batch-command";
import { RenameSceneCommand } from "@/commands/scene/rename-scene";
import { ToggleTrackVisibilityCommand } from "@/commands/timeline/track/toggle-track-visibility";
import { RemoveMediaAssetCommand } from "@/commands/media/remove-media-asset";
import { AddMediaAssetCommand } from "@/commands/media/add-media-asset";
import type { MediaAsset } from "@/media/types";
import { storageService } from "@/services/storage/service";
import { useOnboardingStore } from "@/onboarding/store";
import type { SceneTracks } from "@/timeline/types";
import { fakeEditor, videoClip } from "./fixtures";

const effects: string[] = [];
const originals = {
	save: storageService.saveMediaAsset.bind(storageService),
	remove: storageService.deleteMediaAsset.bind(storageService),
	revoke: URL.revokeObjectURL.bind(URL),
};

beforeEach(() => {
	effects.length = 0;
	storageService.saveMediaAsset = ({ mediaAsset }) => {
		effects.push(`save:${mediaAsset.id}`);
		return Promise.resolve();
	};
	storageService.deleteMediaAsset = ({ id }) => {
		effects.push(`delete:${id}`);
		return Promise.resolve();
	};
	URL.revokeObjectURL = (url: string) => {
		effects.push(`revoke:${url}`);
	};
});

afterEach(() => {
	storageService.saveMediaAsset = originals.save;
	storageService.deleteMediaAsset = originals.remove;
	URL.revokeObjectURL = originals.revoke;
	EditorCore.reset();
});

const asset = (id: string): MediaAsset => ({ id, name: `${id}.mp4`, type: "video", file: new File([], `${id}.mp4`), url: `blob:${id}` });

function setUp({ otherSceneTracks }: { otherSceneTracks?: SceneTracks } = {}) {
	const setup = fakeEditor({ otherSceneTracks });
	Object.assign(EditorCore, { instance: setup.editor });
	Object.assign(setup.editor.project, { ratchetFpsForImportedMedia: () => null });
	return setup;
}

describe("T13 review regressions", () => {
	test("a refused change runs none of its irreversible media effects (remove, then refuse)", () => {
		const { editor, command } = setUp();
		editor.media.setAssets({ assets: [asset("unused")] });
		command.execute({ command: new BatchCommand([new RemoveMediaAssetCommand({ projectId: "project_1", assetId: "unused" }), new ToggleTrackVisibilityCommand("text")]) });
		expect(effects).toEqual([]);
		expect(editor.media.getAssets().map((item) => item.id)).toEqual(["unused"]);
		expect(command.canUndo()).toBe(false);
	});

	test("a refused change never writes new media to storage (add, then refuse)", () => {
		const { editor, command } = setUp();
		const add = new AddMediaAssetCommand({ projectId: "project_1", asset: { name: "new.mp4", type: "video", file: new File([], "new.mp4") } });
		command.execute({ command: new BatchCommand([add, new ToggleTrackVisibilityCommand("text")]) });
		expect(effects).toEqual([]);
		expect(editor.media.getAssets()).toEqual([]);
	});

	test("a committed change runs its effects once, after it commits", () => {
		const { editor, command } = setUp();
		editor.media.setAssets({ assets: [asset("unused")] });
		command.execute({ command: new RemoveMediaAssetCommand({ projectId: "project_1", assetId: "unused" }) });
		expect(effects).toEqual(["revoke:blob:unused", "delete:unused"]);
		expect(command.canUndo()).toBe(true);
	});

	test("a command run inside another is part of it: no extra history, and earlier redo survives a refusal", () => {
		const { editor, command, state } = setUp();
		editor.media.setAssets({ assets: [asset("media_b")] });
		command.execute({ command: new RenameSceneCommand({ sceneId: "scene_1", newName: "First" }) });
		command.undo();
		expect(command.canRedo()).toBe(true);
		command.execute({
			command: new BatchCommand([new RemoveMediaAssetCommand({ projectId: "project_1", assetId: "media_b" }), new ToggleTrackVisibilityCommand("text")]),
		});
		expect(state.tracks.main.elements.map((element) => element.id)).toEqual(["a", "b", "c"]);
		expect(command.canUndo()).toBe(false);
		expect(command.canRedo()).toBe(true);
		expect(effects).toEqual([]);
	});

	test("rename, refuse, remove: the whole batch is undone, the refusal is not swallowed", () => {
		const { editor, command, state } = setUp();
		editor.media.setAssets({ assets: [asset("media_b")] });
		command.execute({
			command: new BatchCommand([
				new RenameSceneCommand({ sceneId: "scene_1", newName: "Renamed" }),
				new ToggleTrackVisibilityCommand("text"),
				new RemoveMediaAssetCommand({ projectId: "project_1", assetId: "media_b" }),
			]),
		});
		expect(editor.scenes.getActiveScene().name).toBe("scene_1");
		expect(state.tracks.main.elements.map((element) => element.id)).toEqual(["a", "b", "c"]);
		expect(editor.media.getAssets().map((item) => item.id)).toEqual(["media_b"]);
		expect(command.canUndo()).toBe(false);
		expect(effects).toEqual([]);
	});

	test("removing media takes its clips out of every scene, so none point at deleted media", () => {
		const other: SceneTracks = {
			main: { id: "B-main", name: "Main", type: "video", muted: false, hidden: false, elements: [videoClip({ id: "x", start: 0, duration: 2 })] },
			overlay: [],
			audio: [],
		};
		const { editor, command } = setUp({ otherSceneTracks: other });
		editor.media.setAssets({ assets: [asset("media_x")] });
		command.execute({ command: new RemoveMediaAssetCommand({ projectId: "project_1", assetId: "media_x" }) });
		const sceneTwo = editor.scenes.getScenes().find((scene) => scene.id === "scene_2");
		expect(sceneTwo?.tracks.main.elements).toEqual([]);
		command.undo();
		const restored = editor.scenes.getScenes().find((scene) => scene.id === "scene_2");
		expect(restored?.tracks.main.elements.map((element) => element.id)).toEqual(["x"]);
	});

	test("changing voice or speed, or any narration control, cancels a pending tour advance", async () => {
		for (const change of [
			() => useOnboardingStore.getState().setVoice("bm_george"),
			() => useOnboardingStore.getState().setSpeed(0.75),
			() => useOnboardingStore.getState().invalidateTourAdvance(),
		]) {
			useOnboardingStore.getState().startTour();
			useOnboardingStore.getState().setTourStep(4);
			useOnboardingStore.getState().scheduleTourAdvance({ fromStep: 4, delayMs: 10 });
			change();
			await Bun.sleep(40);
			expect(useOnboardingStore.getState().tourStep).toBe(4);
			useOnboardingStore.getState().closeTour();
		}
	});
});
