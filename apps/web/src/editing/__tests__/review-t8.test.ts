/**
 * Regression tests for the eight defects found by Codex's independent review (T8, 1 Dec 2026). Each test reproduces
 * the reported scenario against the real CommandManager, ScenesManager and TimelineManager.
 */
import { describe, expect, test } from "bun:test";
import { Command } from "@/commands/base-command";
import type { CommandResult } from "@/commands/base-command";
import type { EditPlan } from "@/editing/operations";
import { findElement, LOOK_EFFECT_TYPE, stagePlan } from "@/editing/stage";
import { proposeLook } from "@/ai/local-director";
import type { ElementSummary, ProjectContext } from "@/ai/context";
import type { SceneTracks, TimelineElement } from "@/timeline/types";
import { fakeEditor, protect, sampleTracks, videoClip } from "./fixtures";

const lookPlan = ({ base, key, elementId = "a" }: { base: string; key: string; elementId?: string }): EditPlan => ({
	schemaVersion: 1,
	id: `plan_${key}`,
	projectId: "project_1",
	baseRevisionId: base,
	idempotencyKey: key,
	purpose: "warmer",
	operations: [{ kind: "apply_look", target: { trackId: "main", elementId }, look: { id: "warm_analogue", version: 1 }, parameters: { strength: 0.65 }, scope: "footage_only" }],
	evidence: [],
});

const opacityPlan = ({ base, key, opacity }: { base: string; key: string; opacity: number }): EditPlan => ({
	...lookPlan({ base, key }),
	operations: [{ kind: "set_params", target: { trackId: "main", elementId: "b" }, params: { opacity } }],
});

const element = ({ tracks, trackId = "main", elementId }: { tracks: SceneTracks; trackId?: string; elementId: string }) =>
	findElement({ tracks, trackId, elementId })?.element;
const lookOn = (candidate: TimelineElement | undefined) =>
	candidate && "effects" in candidate ? candidate.effects?.find((effect) => effect.type === LOOK_EFFECT_TYPE) : undefined;

const otherScene = (): SceneTracks => ({
	main: { id: "B-main", name: "Main", type: "video", muted: false, hidden: false, elements: [videoClip({ id: "B-only", start: 0, duration: 2 })] },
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

describe("T8 review regressions", () => {
	test("1. undo after switching scenes restores the edited scene and leaves the other untouched", async () => {
		const { editor, gateway, command } = fakeEditor({ otherSceneTracks: otherScene() });
		gateway.apply({ plan: lookPlan({ base: gateway.currentRevision(), key: "k1" }), actor: { kind: "agent", id: "x" } });
		await editor.scenes.switchToScene({ sceneId: "scene_2" });
		command.undo();
		const sceneTwo = editor.scenes.getScenes().find((scene) => scene.id === "scene_2");
		const sceneOne = editor.scenes.getScenes().find((scene) => scene.id === "scene_1");
		expect(sceneTwo?.tracks.main.elements.map((e) => e.id)).toEqual(["B-only"]);
		expect(lookOn(element({ tracks: sceneOne!.tracks, elementId: "a" }))).toBeUndefined();
	});

	test("2. a proposal preview does not follow the person into another scene", async () => {
		const { editor, gateway } = fakeEditor({ otherSceneTracks: otherScene() });
		gateway.propose({ plan: lookPlan({ base: gateway.currentRevision(), key: "k2" }), owner: "test" });
		expect(editor.timeline.hasProposal()).toBe(true);
		await editor.scenes.switchToScene({ sceneId: "scene_2" });
		expect(editor.timeline.hasProposal()).toBe(false);
		expect(editor.timeline.getPreviewTracks()?.main.id).toBe("B-main");
	});

	test("3. committing a manual property preview never accepts a pending proposal", () => {
		const { editor, gateway, state } = fakeEditor();
		gateway.propose({ plan: lookPlan({ base: gateway.currentRevision(), key: "k3" }), owner: "test" });
		const b = element({ tracks: state.tracks, elementId: "b" })!;
		editor.timeline.previewElements({ updates: [{ trackId: "main", elementId: "b", updates: { params: { ...b.params, opacity: 0.5 } } }] });
		editor.timeline.commitPreview();
		expect(lookOn(element({ tracks: state.tracks, elementId: "a" }))).toBeUndefined();
		expect(element({ tracks: state.tracks, elementId: "b" })?.params.opacity).toBe(0.5);
		expect(gateway.journal()).toHaveLength(0);
	});

	test("4. a save that finishes after an edit keeps the edit's journal entry", async () => {
		const { ProjectManager } = await import("@/core/managers/project-manager");
		const { storageService } = await import("@/services/storage/service");
		const { editor, gateway } = fakeEditor();
		const manager = new ProjectManager(editor);
		manager.setActiveProject({ project: editor.project.getActive() });
		Object.assign(editor, { project: manager });
		let release: () => void = () => {};
		const original = storageService.saveProject.bind(storageService);
		storageService.saveProject = () => new Promise<void>((resolve) => (release = resolve));
		try {
			const saving = manager.saveCurrentProject();
			gateway.apply({ plan: lookPlan({ base: gateway.currentRevision(), key: "k4" }), actor: { kind: "agent", id: "x" } });
			expect(manager.getActive().editing?.journal).toHaveLength(1);
			release();
			await saving;
			expect(manager.getActive().editing?.journal).toHaveLength(1);
			expect(manager.getActive().editing?.delivered?.k4).toBeDefined();
		} finally {
			storageService.saveProject = original;
		}
	});

	test("5. selecting only a title does not quietly grade all the footage", () => {
		const elements: ElementSummary[] = [
			{ trackId: "main", elementId: "a", type: "video", name: "a", startSeconds: 0, durationSeconds: 4, selected: false },
			{ trackId: "text", elementId: "t", type: "text", name: "Title", startSeconds: 0, durationSeconds: 3, selected: true },
		];
		const context: ProjectContext = {
			projectId: "project_1", revisionId: "rev_0000000000000000",
			canvasSize: { width: 1080, height: 1920 }, durationSeconds: 4,
			textTracks: [{ id: "text", name: "Text", hidden: false, elementIds: ["t"] }],
			audioTracks: [], overlayTracks: [], mediaAssets: [], library: [],
			elements, selected: elements.filter((e) => e.selected), looks: [], operations: [],
		};
		expect(proposeLook({ instruction: "make the selected title warmer", context, requestId: "r" }).kind).toBe("unsupported");
	});

	test("6. a delivered request stays deduplicated after the visible journal rolls over", () => {
		const { gateway } = fakeEditor();
		const original = gateway.currentRevision();
		const first = opacityPlan({ base: original, key: "R", opacity: 0.5 });
		expect(gateway.apply({ plan: first, actor: { kind: "agent", id: "x" } }).status).toBe("applied");
		for (let i = 0; i < 501; i += 1) {
			const opacity = i === 500 ? 1 : i % 2 === 0 ? 0.6 : 0.7;
			gateway.apply({ plan: opacityPlan({ base: gateway.currentRevision(), key: `n${i}`, opacity }), actor: { kind: "agent", id: "x" } });
		}
		expect(gateway.journal().length).toBeLessThanOrEqual(500);
		expect(gateway.currentRevision()).toBe(original);
		expect(gateway.apply({ plan: first, actor: { kind: "agent", id: "x" } }).status).toBe("duplicate");
	});

	test("7. manual edits cannot change a protected aspect or remove protection by another route", () => {
		const { editor, command, state } = fakeEditor();
		const before = state.tracks;
		const [textTrack] = before.overlay;
		if (textTrack.type !== "text") throw new Error("fixture: expected a text track");
		const retitled: SceneTracks = {
			...before,
			overlay: [{ ...textTrack, elements: textTrack.elements.map((e) => ({ ...e, params: { ...e.params, content: "Changed despite lock" } })) }],
		};
		command.execute({ command: new PublishCommand(() => editor.timeline.updateTracks(retitled)) });
		expect(element({ tracks: state.tracks, trackId: "text", elementId: "t" })?.params.content).toBe("Discipline");
		expect(command.canUndo()).toBe(false);

		const unprotected: SceneTracks = { ...before, main: { ...before.main, elements: before.main.elements.map((e) => ({ ...e, protection: undefined })) } };
		expect(editor.scenes.updateSceneTracks({ tracks: unprotected })).toBe(false);
		expect(element({ tracks: state.tracks, elementId: "c" })?.protection?.role).toBe("ending");

		const appendedAfterEnding: SceneTracks = { ...before, main: { ...before.main, elements: [...before.main.elements, videoClip({ id: "d", start: 12, duration: 2 })] } };
		expect(editor.scenes.updateSceneTracks({ tracks: appendedAfterEnding })).toBe(false);
	});

	test("8. removing and re-adding a look does not revive the old look's animation", () => {
		const tracks = sampleTracks();
		const graded = stagePlan({ tracks, operations: lookPlan({ base: "rev_0000000000000000", key: "x" }).operations });
		const withAnimation: SceneTracks = {
			...graded,
			main: { ...graded.main, elements: graded.main.elements.map((e) => (e.id === "a" ? { ...e, animations: { "effects.look_a.params.strength": undefined } } : e)) },
		};
		const removed = stagePlan({ tracks: withAnimation, operations: [{ kind: "remove_look", target: { trackId: "main", elementId: "a" } }] });
		expect(Object.keys(element({ tracks: removed, elementId: "a" })?.animations ?? {})).toEqual([]);
		const reapplied = stagePlan({ tracks: removed, operations: lookPlan({ base: "rev_0000000000000000", key: "y" }).operations });
		expect(Object.keys(element({ tracks: reapplied, elementId: "a" })?.animations ?? {})).toEqual([]);
		expect(protect("ending").role).toBe("ending");
	});
});
