/**
 * Regression tests for the defects Codex's second independent review (T9, 1 Dec 2026) reproduced: undo acting on the
 * wrong scene or project, previews and history surviving a project load, scene-list publication and track visibility
 * bypassing protection, and Accept committing a proposal other than the one on screen.
 */
import { describe, expect, test } from "bun:test";
import type { EditPlan } from "@/editing/operations";
import { findElement, LOOK_EFFECT_TYPE } from "@/editing/stage";
import { TracksSnapshotCommand } from "@/commands/timeline/tracks-snapshot";
import type { TProject } from "@/project/types";
import type { SceneTracks, TimelineElement } from "@/timeline/types";
import { EditorCore } from "@/core";
import { fakeEditor, videoClip } from "./fixtures";

const opacityPlan = ({ base, key, opacity, elementId = "b" }: { base: string; key: string; opacity: number; elementId?: string }): EditPlan => ({
	schemaVersion: 1,
	id: `plan_${key}`,
	projectId: "project_1",
	baseRevisionId: base,
	idempotencyKey: key,
	purpose: "test",
	operations: [{ kind: "set_params", target: { trackId: "main", elementId }, params: { opacity } }],
	evidence: [],
});

const lookPlan = ({ base, key }: { base: string; key: string }): EditPlan => ({
	...opacityPlan({ base, key, opacity: 1 }),
	operations: [{ kind: "apply_look", target: { trackId: "main", elementId: "a" }, look: { id: "warm_analogue", version: 1 }, parameters: { strength: 0.65 }, scope: "footage_only" }],
});

const element = ({ tracks, trackId = "main", elementId }: { tracks: SceneTracks; trackId?: string; elementId: string }) =>
	findElement({ tracks, trackId, elementId })?.element;
const opacityOf = (candidate: TimelineElement | undefined) => candidate?.params.opacity;
const hasLook = (candidate: TimelineElement | undefined) =>
	candidate !== undefined && "effects" in candidate && (candidate.effects ?? []).some((effect) => effect.type === LOOK_EFFECT_TYPE);

const otherScene = (): SceneTracks => ({
	main: { id: "B-main", name: "Main", type: "video", muted: false, hidden: false, elements: [videoClip({ id: "b", start: 0, duration: 2 })] },
	overlay: [],
	audio: [],
});

describe("T9 review regressions", () => {
	test("undo of a manual edit made in scene A returns to scene A and leaves scene B untouched", async () => {
		const { editor, command } = fakeEditor({ otherSceneTracks: otherScene() });
		// Timeline commands reach the editor through the singleton; make it this editor so the real path runs.
		Object.assign(EditorCore, { instance: editor });
		const before = editor.scenes.getActiveScene().tracks;
		const after: SceneTracks = {
			...before,
			main: { ...before.main, elements: before.main.elements.map((e) => (e.id === "b" ? { ...e, params: { ...e.params, opacity: 0.3 } } : e)) },
		};
		command.execute({ command: new TracksSnapshotCommand({ before, after }) });
		expect(opacityOf(element({ tracks: editor.scenes.getActiveScene().tracks, elementId: "b" }))).toBe(0.3);
		await editor.scenes.switchToScene({ sceneId: "scene_2" });
		command.undo();
		EditorCore.reset();
		const sceneOne = editor.scenes.getScenes().find((scene) => scene.id === "scene_1");
		const sceneTwo = editor.scenes.getScenes().find((scene) => scene.id === "scene_2");
		expect(editor.scenes.getActiveScene().id).toBe("scene_1");
		expect(opacityOf(element({ tracks: sceneOne!.tracks, elementId: "b" }))).toBe(1);
		expect(sceneTwo?.tracks.main.id).toBe("B-main");
		expect(opacityOf(element({ tracks: sceneTwo!.tracks, trackId: "B-main", elementId: "b" }))).toBe(1);
	});

	test("history made in another project is never undone into the open one", () => {
		const { editor, command, gateway, state } = fakeEditor();
		gateway.apply({ plan: opacityPlan({ base: gateway.currentRevision(), key: "p1", opacity: 0.4 }), actor: { kind: "agent", id: "x" } });
		const project2: TProject = { ...state.project, metadata: { ...state.project.metadata, id: "project_2" } };
		editor.project.setActiveProject({ project: project2 });
		const tracksInProject2 = editor.scenes.getActiveScene().tracks;
		command.undo();
		expect(editor.scenes.getActiveScene().tracks).toBe(tracksInProject2);
		expect(command.canUndo()).toBe(false);
	});

	test("loading a project clears undo history and any preview or proposal", async () => {
		const { ProjectManager } = await import("@/core/managers/project-manager");
		const { storageService } = await import("@/services/storage/service");
		const { editor, command, gateway, state } = fakeEditor();
		Object.assign(editor, {
			media: { clearAllAssets: () => {}, loadProjectMedia: () => Promise.resolve(), getAssets: () => [], setAssets: () => {} },
			save: { pause: () => {}, resume: () => {}, markDirty: () => {} },
		});
		const manager = new ProjectManager(editor);
		Object.assign(manager, { storageMigrationPromise: Promise.resolve() });
		manager.setActiveProject({ project: { ...state.project, scenes: editor.scenes.getScenes() } });
		Object.assign(editor, { project: manager });

		gateway.apply({ plan: opacityPlan({ base: gateway.currentRevision(), key: "l1", opacity: 0.4 }), actor: { kind: "agent", id: "x" } });
		gateway.propose({ plan: lookPlan({ base: gateway.currentRevision(), key: "l2" }), owner: "test" });
		expect(command.canUndo()).toBe(true);
		expect(editor.timeline.hasProposal()).toBe(true);

		const project2: TProject = {
			...state.project,
			metadata: { ...state.project.metadata, id: "project_2", thumbnail: "data:," },
			scenes: editor.scenes.getScenes(),
		};
		const original = storageService.loadProject.bind(storageService);
		storageService.loadProject = () => Promise.resolve({ project: project2 });
		try {
			await manager.loadProject({ id: "project_2" });
		} finally {
			storageService.loadProject = original;
		}
		expect(command.canUndo()).toBe(false);
		expect(editor.timeline.hasProposal()).toBe(false);
	});

	test("a scene-list change that alters or removes protected work is refused", () => {
		const { editor } = fakeEditor({ otherSceneTracks: otherScene() });
		const scenes = editor.scenes.getScenes();
		const renamed = scenes.map((scene) => (scene.id === "scene_1" ? { ...scene, name: "Renamed" } : scene));
		expect(editor.scenes.setScenes({ scenes: renamed })).toBe(true);

		const withoutProtectedScene = editor.scenes.getScenes().filter((scene) => scene.id !== "scene_1");
		expect(editor.scenes.setScenes({ scenes: withoutProtectedScene })).toBe(false);
		expect(editor.scenes.takeRejection()?.[0]).toContain("holds protected work");

		const tampered = editor.scenes.getScenes().map((scene) =>
			scene.id === "scene_1"
				? { ...scene, tracks: { ...scene.tracks, main: { ...scene.tracks.main, elements: scene.tracks.main.elements.filter((e) => e.id !== "c") } } }
				: scene,
		);
		expect(editor.scenes.setScenes({ scenes: tampered })).toBe(false);
		expect(editor.scenes.getScenes().find((scene) => scene.id === "scene_1")?.name).toBe("Renamed");
	});

	test("hiding the track of a protected title, or muting the track of a protected ending, is refused", () => {
		const { editor, state } = fakeEditor();
		const before = state.tracks;
		const hiddenTitle: SceneTracks = { ...before, overlay: before.overlay.map((track) => ({ ...track, hidden: true })) };
		expect(editor.scenes.updateSceneTracks({ tracks: hiddenTitle })).toBe(false);
		expect(editor.scenes.takeRejection()?.join(" ")).toContain("hide");

		const mutedEnding: SceneTracks = { ...before, main: { ...before.main, muted: true } };
		expect(editor.scenes.updateSceneTracks({ tracks: mutedEnding })).toBe(false);
		expect(editor.scenes.takeRejection()?.join(" ")).toContain("silence");

		const hiddenUnprotected: SceneTracks = { ...before, audio: [] };
		expect(editor.scenes.updateSceneTracks({ tracks: hiddenUnprotected })).toBe(true);
	});

	test("Accept commits only the proposal on screen: an earlier proposal from another owner is stale", () => {
		const { gateway, state } = fakeEditor();
		const base = gateway.currentRevision();
		const agent = gateway.propose({ plan: opacityPlan({ base, key: "agent", opacity: 0.2 }), owner: "agent" });
		const director = gateway.propose({ plan: opacityPlan({ base, key: "director", opacity: 0.8 }), owner: "director" });
		if (!agent.ok || !director.ok) throw new Error("both plans should stage");

		expect(gateway.acceptProposal({ proposalId: agent.proposalId, actor: { kind: "agent", id: "agent" } }).status).toBe("stale");
		expect(opacityOf(element({ tracks: state.tracks, elementId: "b" }))).toBe(1);
		expect(gateway.acceptProposal({ proposalId: director.proposalId, actor: { kind: "agent", id: "director" } }).status).toBe("applied");
		expect(opacityOf(element({ tracks: state.tracks, elementId: "b" }))).toBe(0.8);
	});

	test("a proposal made in one scene cannot be accepted from another, even with identical content", async () => {
		const { editor, gateway } = fakeEditor({ otherSceneTracks: editorTracksCopy() });
		const shown = gateway.propose({ plan: opacityPlan({ base: gateway.currentRevision(), key: "s1", opacity: 0.5 }), owner: "agent" });
		if (!shown.ok) throw new Error("plan should stage");
		await editor.scenes.switchToScene({ sceneId: "scene_2" });
		expect(gateway.acceptProposal({ proposalId: shown.proposalId, actor: { kind: "agent", id: "agent" } }).status).toBe("stale");
		const sceneTwo = editor.scenes.getScenes().find((scene) => scene.id === "scene_2");
		expect(opacityOf(element({ tracks: sceneTwo!.tracks, elementId: "b" }))).toBe(1);
		expect(hasLook(element({ tracks: sceneTwo!.tracks, elementId: "a" }))).toBe(false);
	});
});

function editorTracksCopy(): SceneTracks {
	return fakeEditor().state.tracks;
}
