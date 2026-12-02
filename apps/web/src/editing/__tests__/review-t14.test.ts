/**
 * Regression tests for Codex's sixth review (T14, 1 Dec 2026) at 6d6bb597: a refused undo leaking a file URL, a command
 * crashing mid-change, failed-save clean-up missing other scenes, and media-import undo leaving the raised frame rate.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { EditorCore } from "@/core";
import { Command } from "@/commands/base-command";
import type { CommandResult } from "@/commands/base-command";
import { BatchCommand } from "@/commands/batch-command";
import { RenameSceneCommand } from "@/commands/scene/rename-scene";
import { RemoveMediaAssetCommand } from "@/commands/media/remove-media-asset";
import { AddMediaAssetCommand } from "@/commands/media/add-media-asset";
import { UpdateProjectSettingsCommand } from "@/commands/project/update-project-settings";
import type { MediaAsset } from "@/media/types";
import type { TProject } from "@/project/types";
import { storageService } from "@/services/storage/service";
import type { SceneTracks } from "@/timeline/types";
import { fakeEditor, videoClip } from "./fixtures";

const effects: string[] = [];
let created = 0;
const originals = {
	save: storageService.saveMediaAsset.bind(storageService),
	remove: storageService.deleteMediaAsset.bind(storageService),
	revoke: URL.revokeObjectURL.bind(URL),
	create: URL.createObjectURL.bind(URL),
};

beforeEach(() => {
	effects.length = 0;
	created = 0;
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
	URL.createObjectURL = () => {
		created += 1;
		return `blob:created-${created}`;
	};
});

afterEach(() => {
	storageService.saveMediaAsset = originals.save;
	storageService.deleteMediaAsset = originals.remove;
	URL.revokeObjectURL = originals.revoke;
	URL.createObjectURL = originals.create;
	EditorCore.reset();
});

const asset = (id: string): MediaAsset => ({ id, name: `${id}.mp4`, type: "video", file: new File([], `${id}.mp4`), url: `blob:${id}` });

function setUp({ otherSceneTracks }: { otherSceneTracks?: SceneTracks } = {}) {
	const setup = fakeEditor({ otherSceneTracks });
	Object.assign(EditorCore, { instance: setup.editor });
	return setup;
}

/** Does nothing on execute; its undo publishes a change to the protected title, which the guard refuses. */
class RefusedUndo extends Command {
	execute(): CommandResult | undefined {
		return undefined;
	}
	undo(): void {
		const editor = EditorCore.getInstance();
		const tracks = editor.scenes.getActiveScene().tracks;
		const [textTrack] = tracks.overlay;
		if (textTrack.type !== "text") return;
		editor.timeline.updateTracks({ ...tracks, overlay: [{ ...textTrack, elements: textTrack.elements.map((e) => ({ ...e, params: { ...e.params, content: "x" } })) }] });
	}
}

class Throws extends Command {
	constructor(private readonly when: "execute" | "undo") {
		super();
	}
	execute(): CommandResult | undefined {
		if (this.when === "execute") throw new Error("boom");
		return undefined;
	}
	undo(): void {
		if (this.when === "undo") throw new Error("boom");
	}
}

describe("T14 review regressions", () => {
	test("a refused undo releases the file URL it created", () => {
		const { editor, command } = setUp();
		editor.media.setAssets({ assets: [asset("unused")] });
		command.execute({ command: new BatchCommand([new RemoveMediaAssetCommand({ projectId: "project_1", assetId: "unused" }), new RefusedUndo()]) });
		effects.length = 0;
		command.undo();
		expect(created).toBe(1);
		expect(effects).toEqual(["revoke:blob:created-1"]);
		expect(editor.media.getAssets()).toEqual([]);
		expect(command.canUndo()).toBe(true);
	});

	test("a command that crashes mid-change is rolled back, its effects never run, and the error still surfaces", () => {
		const { editor, command } = setUp();
		editor.media.setAssets({ assets: [asset("unused")] });
		expect(() =>
			command.execute({
				command: new BatchCommand([
					new RenameSceneCommand({ sceneId: "scene_1", newName: "renamed" }),
					new RemoveMediaAssetCommand({ projectId: "project_1", assetId: "unused" }),
					new Throws("execute"),
				]),
			}),
		).toThrow("boom");
		expect(editor.scenes.getActiveScene().name).toBe("scene_1");
		expect(editor.media.getAssets().map((item) => item.id)).toEqual(["unused"]);
		command.execute({ command: new UpdateProjectSettingsCommand({ fps: { numerator: 25, denominator: 1 } }) });
		expect(effects).toEqual([]);
	});

	test("an undo that crashes keeps its history entry", () => {
		const { command } = setUp();
		command.execute({ command: new Throws("undo") });
		expect(() => command.undo()).toThrow("boom");
		expect(command.canUndo()).toBe(true);
		expect(command.canRedo()).toBe(false);
	});

	test("if saving imported media fails, its clips are removed from every scene", async () => {
		const other: SceneTracks = { main: { id: "B-main", name: "Main", type: "video", muted: false, hidden: false, elements: [] }, overlay: [], audio: [] };
		const { editor, command } = setUp({ otherSceneTracks: other });
		Object.assign(editor.project, { ratchetFpsForImportedMedia: () => null });
		let fail: (error: Error) => void = () => {};
		storageService.saveMediaAsset = () => new Promise<void>((_, reject) => (fail = reject));
		const add = new AddMediaAssetCommand({ projectId: "project_1", asset: { name: "new.mp4", type: "video", file: new File([], "new.mp4") } });
		command.execute({ command: add });
		const clip = { ...videoClip({ id: "uses-new", start: 0, duration: 1 }), mediaId: add.getAssetId() };
		const sceneOne = editor.scenes.getActiveScene().tracks;
		editor.timeline.updateTracks({ ...sceneOne, main: { ...sceneOne.main, elements: [...sceneOne.main.elements, { ...clip, startTime: sceneOne.main.elements[2].startTime }] } });
		expect(editor.scenes.getActiveScene().tracks.main.elements.some((element) => element.id === "uses-new")).toBe(true);
		await editor.scenes.switchToScene({ sceneId: "scene_2" });
		fail(new Error("disk full"));
		await Bun.sleep(5);
		const first = editor.scenes.getScenes().find((scene) => scene.id === "scene_1");
		expect(first?.tracks.main.elements.some((element) => element.id === "uses-new")).toBe(false);
		expect(editor.media.getAssets()).toEqual([]);
	});

	test("undoing a media import puts back the frame rate it raised", () => {
		const { editor, command, state } = setUp();
		const raised = { numerator: 60, denominator: 1 };
		state.project = { ...state.project, settings: { ...state.project.settings, fps: { numerator: 30, denominator: 1 } } } as TProject;
		Object.assign(editor.project, {
			ratchetFpsForImportedMedia: () => {
				state.project = { ...state.project, settings: { ...state.project.settings, fps: raised } } as TProject;
				return raised;
			},
		});
		command.execute({ command: new AddMediaAssetCommand({ projectId: "project_1", asset: { name: "a.mp4", type: "video", file: new File([], "a.mp4") } }) });
		expect(state.project.settings.fps).toEqual(raised);
		command.undo();
		expect(state.project.settings.fps).toEqual({ numerator: 30, denominator: 1 });
	});
});
