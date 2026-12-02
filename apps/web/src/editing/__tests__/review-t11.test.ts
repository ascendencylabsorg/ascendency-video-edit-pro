/**
 * Regression tests for the eight defects Codex's third independent review (T11, 1 Dec 2026) reproduced at 74764c60.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { EditorCore } from "@/core";
import { Command } from "@/commands/base-command";
import type { CommandResult } from "@/commands/base-command";
import { BatchCommand } from "@/commands/batch-command";
import { DeleteSceneCommand } from "@/commands/scene/delete-scene";
import { useKeybindingsStore } from "@/actions/keybindings-store";
import { AgentBridge, useAgentBridgeStore } from "@/ai/bridge/agent-bridge";
import { parseExtras } from "@/components/brand/clock";
import type { EditPlan } from "@/editing/operations";
import { findElement } from "@/editing/stage";
import { useOnboardingStore } from "@/onboarding/store";
import type { SceneTracks } from "@/timeline/types";
import { fakeEditor, videoClip } from "./fixtures";

afterEach(() => EditorCore.reset());

const opacityPlan = ({ base, key, opacity }: { base: string; key: string; opacity: number }): EditPlan => ({
	schemaVersion: 1,
	id: `plan_${key}`,
	projectId: "project_1",
	baseRevisionId: base,
	idempotencyKey: key,
	purpose: "test",
	operations: [{ kind: "set_params", target: { trackId: "main", elementId: "b" }, params: { opacity } }],
	evidence: [],
});

const opacityOfB = (tracks: SceneTracks) => findElement({ tracks, trackId: "main", elementId: "b" })?.element.params.opacity;

const otherScene = (): SceneTracks => ({
	main: { id: "B-main", name: "Main", type: "video", muted: false, hidden: false, elements: [videoClip({ id: "x", start: 0, duration: 2 })] },
	overlay: [],
	audio: [],
});

class PublishCommand extends Command {
	constructor(
		private readonly publish: () => void,
	) {
		super();
	}
	execute(): CommandResult | undefined {
		this.publish();
		return undefined;
	}
	undo(): void {}
}

describe("T11 review regressions", () => {
	test("1. deleting the active scene can be undone, and older history survives", async () => {
		const { editor, command, gateway } = fakeEditor({ otherSceneTracks: otherScene() });
		Object.assign(EditorCore, { instance: editor });
		gateway.apply({ plan: opacityPlan({ base: gateway.currentRevision(), key: "older", opacity: 0.5 }), actor: { kind: "agent", id: "x" } });
		await editor.scenes.switchToScene({ sceneId: "scene_2" });
		command.execute({ command: new DeleteSceneCommand("scene_2") });
		expect(editor.scenes.getScenes().map((scene) => scene.id)).toEqual(["scene_1"]);
		command.undo();
		expect(editor.scenes.getScenes().map((scene) => scene.id)).toEqual(["scene_1", "scene_2"]);
		expect(command.canUndo()).toBe(true);
		expect(command.canRedo()).toBe(true);
	});

	test("2. a batch that is refused in part changes nothing at all (all or nothing)", () => {
		const { editor, command, state } = fakeEditor();
		const before = state.tracks;
		const unprotectedChange: SceneTracks = {
			...before,
			main: { ...before.main, elements: before.main.elements.map((e) => (e.id === "b" ? { ...e, params: { ...e.params, opacity: 0.4 } } : e)) },
		};
		const [textTrack] = before.overlay;
		if (textTrack.type !== "text") throw new Error("fixture: expected a text track");
		const protectedChange = (tracks: SceneTracks): SceneTracks => ({
			...tracks,
			overlay: [{ ...textTrack, elements: textTrack.elements.map((e) => ({ ...e, params: { ...e.params, content: "Changed" } })) }],
		});
		command.execute({
			command: new BatchCommand([
				new PublishCommand(() => editor.timeline.updateTracks(unprotectedChange)),
				new PublishCommand(() => editor.timeline.updateTracks(protectedChange(state.tracks))),
			]),
		});
		expect(opacityOfB(state.tracks)).toBe(1);
		expect(state.tracks).toBe(before);
		expect(command.canUndo()).toBe(false);
	});

	test("3. a scene list with duplicate ids is refused", () => {
		const { editor } = fakeEditor();
		const [scene] = editor.scenes.getScenes();
		const tampered = { ...scene, tracks: { ...scene.tracks, overlay: [] } };
		expect(editor.scenes.setScenes({ scenes: [tampered, scene] })).toBe(false);
		expect(editor.scenes.getActiveScene().tracks.overlay.length).toBe(1);
	});

	test("4. reloading the same project leaves no proposal that can still be accepted", async () => {
		const { ProjectManager } = await import("@/core/managers/project-manager");
		const { storageService } = await import("@/services/storage/service");
		const { editor, gateway, state } = fakeEditor();
		Object.assign(editor, {
			media: { clearAllAssets: () => {}, loadProjectMedia: () => Promise.resolve(), getAssets: () => [], setAssets: () => {} },
			save: { pause: () => {}, resume: () => {}, markDirty: () => {} },
		});
		const manager = new ProjectManager(editor);
		Object.assign(manager, { storageMigrationPromise: Promise.resolve() });
		const project = { ...state.project, metadata: { ...state.project.metadata, thumbnail: "data:," }, scenes: editor.scenes.getScenes() };
		manager.setActiveProject({ project });
		Object.assign(editor, { project: manager });
		const shown = gateway.propose({ plan: opacityPlan({ base: gateway.currentRevision(), key: "before-reload", opacity: 0.2 }), owner: "agent" });
		if (!shown.ok) throw new Error("plan should stage");
		const original = storageService.loadProject.bind(storageService);
		storageService.loadProject = () => Promise.resolve({ project });
		try {
			await manager.loadProject({ id: "project_1" });
		} finally {
			storageService.loadProject = original;
		}
		expect(gateway.currentProposal()).toBeNull();
		expect(gateway.acceptProposal({ proposalId: shown.proposalId, actor: { kind: "agent", id: "x" } }).status).toBe("stale");
		expect(opacityOfB(editor.scenes.getActiveScene().tracks)).toBe(1);
	});

	test("5. when the agent disconnects, its preview is withdrawn", () => {
		const { editor, gateway } = fakeEditor();
		const shown = gateway.propose({ plan: opacityPlan({ base: gateway.currentRevision(), key: "agent", opacity: 0.3 }), owner: "agent" });
		if (!shown.ok) throw new Error("plan should stage");
		useAgentBridgeStore.setState({
			status: "connected",
			proposal: { proposalId: shown.proposalId, requestId: "agent", agentName: "agent", plan: shown.plan, rationale: [], changes: [] },
		});
		const bridge = new AgentBridge(editor);
		Object.assign(bridge, { socket: { readyState: 3, close: () => {}, send: () => {} } });
		bridge.disconnect({ reason: "test" });
		expect(gateway.currentProposal()).toBeNull();
		expect(editor.timeline.hasProposal()).toBe(false);
	});

	test("6. while the tour is open, the editor's shortcuts (undo and the rest) are held", () => {
		useOnboardingStore.getState().startTour();
		expect(useKeybindingsStore.getState().overlayDepth).toBeGreaterThanOrEqual(1);
		useOnboardingStore.getState().closeTour();
		expect(useKeybindingsStore.getState().openOverlayIds).not.toContain("avep-guided-tour");
	});

	test("7. a narration timer from an earlier tour run cannot move a restarted tour", async () => {
		const store = useOnboardingStore.getState();
		store.startTour();
		useOnboardingStore.getState().setTourStep(4);
		useOnboardingStore.getState().scheduleTourAdvance({ fromStep: 4, delayMs: 10 });
		useOnboardingStore.getState().closeTour();
		useOnboardingStore.getState().startTour();
		await Bun.sleep(40);
		expect(useOnboardingStore.getState().tourStep).toBe(0);
		useOnboardingStore.getState().scheduleTourAdvance({ fromStep: 0, delayMs: 10 });
		await Bun.sleep(40);
		expect(useOnboardingStore.getState().tourStep).toBe(1);
		useOnboardingStore.getState().closeTour();
	});

	test("8. a damaged saved clock is dropped instead of crashing the header", () => {
		const parsed = parseExtras(JSON.stringify([{ tz: "Not/A_Zone", label: "test" }, { tz: "Asia/Dubai", label: "Dubai" }, { tz: 5 }, null]));
		expect(parsed).toEqual([{ tz: "Asia/Dubai", label: "Dubai" }]);
		expect(parseExtras("{not json")).toEqual([]);
	});
});
