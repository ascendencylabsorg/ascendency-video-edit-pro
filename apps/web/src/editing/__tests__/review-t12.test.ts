/**
 * Regression tests for the routes Codex's fourth review (T12, 1 Dec 2026) used to break three T11 fixes at 2f1fa4e8, and
 * for media removal destroying protected source material before the guard could refuse it.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { EditorCore } from "@/core";
import { BatchCommand } from "@/commands/batch-command";
import { CreateSceneCommand } from "@/commands/scene/create-scene";
import { DeleteSceneCommand } from "@/commands/scene/delete-scene";
import { RenameSceneCommand } from "@/commands/scene/rename-scene";
import { UpdateProjectSettingsCommand } from "@/commands/project/update-project-settings";
import { ToggleTrackVisibilityCommand } from "@/commands/timeline/track/toggle-track-visibility";
import { RemoveMediaAssetCommand } from "@/commands/media/remove-media-asset";
import type { EditPlan } from "@/editing/operations";
import type { MediaAsset } from "@/media/types";
import { useOnboardingStore } from "@/onboarding/store";
import type { SceneTracks } from "@/timeline/types";
import { fakeEditor, videoClip } from "./fixtures";

afterEach(() => EditorCore.reset());

const otherScene = (): SceneTracks => ({
	main: { id: "B-main", name: "Main", type: "video", muted: false, hidden: false, elements: [videoClip({ id: "x", start: 0, duration: 2 })] },
	overlay: [],
	audio: [],
});

const opacityPlan = ({ base, key }: { base: string; key: string }): EditPlan => ({
	schemaVersion: 1,
	id: `plan_${key}`,
	projectId: "project_1",
	baseRevisionId: base,
	idempotencyKey: key,
	purpose: "test",
	operations: [{ kind: "set_params", target: { trackId: "main", elementId: "b" }, params: { opacity: 0.5 } }],
	evidence: [],
});

describe("T12 review regressions", () => {
	test("1a. undoing the creation of the scene you are in leaves the main scene active", async () => {
		const { editor, command } = fakeEditor();
		Object.assign(EditorCore, { instance: editor });
		command.execute({ command: new CreateSceneCommand({ name: "New scene" }) });
		const created = editor.scenes.getScenes().find((scene) => scene.name === "New scene");
		if (!created) throw new Error("scene should exist");
		await editor.scenes.switchToScene({ sceneId: created.id });
		command.undo();
		expect(editor.scenes.getScenes().map((scene) => scene.id)).toEqual(["scene_1"]);
		expect(editor.scenes.getActiveSceneOrNull()?.id).toBe("scene_1");
	});

	test("1b. a batch that renames then deletes the active scene undoes fully and keeps older history", async () => {
		const { editor, command, gateway } = fakeEditor({ otherSceneTracks: otherScene() });
		Object.assign(EditorCore, { instance: editor });
		gateway.apply({ plan: opacityPlan({ base: gateway.currentRevision(), key: "older" }), actor: { kind: "agent", id: "x" } });
		await editor.scenes.switchToScene({ sceneId: "scene_2" });
		command.execute({ command: new BatchCommand([new RenameSceneCommand({ sceneId: "scene_2", newName: "Renamed" }), new DeleteSceneCommand("scene_2")]) });
		expect(editor.scenes.getScenes().map((scene) => scene.id)).toEqual(["scene_1"]);
		command.undo();
		expect(editor.scenes.getScenes().map((scene) => scene.id)).toEqual(["scene_1", "scene_2"]);
		expect(command.canUndo()).toBe(true);
		expect(command.canRedo()).toBe(true);
	});

	test("2a. a refused batch also rolls back project settings", () => {
		const { editor, command, state } = fakeEditor();
		Object.assign(EditorCore, { instance: editor });
		const settingsBefore = state.project.settings;
		command.execute({
			command: new BatchCommand([new UpdateProjectSettingsCommand({ canvasSize: { width: 1920, height: 1080 } }), new ToggleTrackVisibilityCommand("text")]),
		});
		expect(editor.project.getActive().settings).toBe(settingsBefore);
		expect(command.canUndo()).toBe(false);
	});

	test("2b. media used by protected work cannot be removed, and nothing is touched", async () => {
		const { storageService } = await import("@/services/storage/service");
		const { editor, command, state } = fakeEditor();
		Object.assign(EditorCore, { instance: editor });
		const asset: MediaAsset = { id: "media_c", name: "Closing line.mp4", type: "video", file: new File([], "Closing line.mp4") };
		editor.media.setAssets({ assets: [asset] });
		let deleted = 0;
		const original = storageService.deleteMediaAsset.bind(storageService);
		storageService.deleteMediaAsset = () => {
			deleted += 1;
			return Promise.resolve();
		};
		try {
			command.execute({ command: new RemoveMediaAssetCommand({ projectId: "project_1", assetId: "media_c" }) });
		} finally {
			storageService.deleteMediaAsset = original;
		}
		expect(deleted).toBe(0);
		expect(editor.media.getAssets()).toEqual([asset]);
		expect(state.tracks.main.elements.map((element) => element.id)).toEqual(["a", "b", "c"]);
		expect(command.canUndo()).toBe(false);
	});

	test("7a. going forward and back again voids a pending auto-advance", async () => {
		useOnboardingStore.getState().startTour();
		useOnboardingStore.getState().setTourStep(4);
		useOnboardingStore.getState().scheduleTourAdvance({ fromStep: 4, delayMs: 10 });
		useOnboardingStore.getState().setTourStep(5);
		useOnboardingStore.getState().setTourStep(4);
		await Bun.sleep(40);
		expect(useOnboardingStore.getState().tourStep).toBe(4);
		useOnboardingStore.getState().closeTour();
	});

	test("7b. pausing and resuming voids a pending auto-advance", async () => {
		useOnboardingStore.getState().startTour();
		useOnboardingStore.getState().setTourStep(2);
		useOnboardingStore.getState().scheduleTourAdvance({ fromStep: 2, delayMs: 10 });
		useOnboardingStore.getState().setTourAutoAdvance(false);
		useOnboardingStore.getState().setTourAutoAdvance(true);
		await Bun.sleep(40);
		expect(useOnboardingStore.getState().tourStep).toBe(2);
		useOnboardingStore.getState().closeTour();
	});
});
