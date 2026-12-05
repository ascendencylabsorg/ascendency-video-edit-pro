import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { EditorCore } from "@/core";
import type { SceneTracks } from "@/timeline/types";
import { fakeEditor, videoClip } from "@/editing/__tests__/fixtures";
import { ImportSceneCommand } from "../import-scene";

/** Plain clips: a scene holding protected work cannot be removed, so it could not be undone. */
const tracks = (): SceneTracks => ({
	main: {
		id: "main",
		name: "Main",
		type: "video",
		muted: false,
		hidden: false,
		elements: [videoClip({ id: "a", start: 0, duration: 4 })],
	},
	overlay: [],
	audio: [],
});

const imported = {
	id: "imported",
	name: "Imported edit",
	// A scene that says it is main must still be imported as one that is not.
	isMain: true,
	tracks: tracks(),
	bookmarks: [],
};

afterEach(() => {
	EditorCore.reset();
});

function executeImport() {
	const { editor } = fakeEditor({ tracks: tracks() });
	spyOn(EditorCore, "getInstance").mockReturnValue(editor);
	const command = new ImportSceneCommand({ scene: imported });
	editor.command.execute({ command });
	return { editor, command };
}

describe("ImportSceneCommand", () => {
	test("adds exactly one scene, never main, and makes it active", () => {
		const { editor, command } = executeImport();

		const scenes = editor.scenes.getScenes();
		expect(scenes).toHaveLength(2);
		expect(scenes.filter((scene) => scene.id === "imported")).toHaveLength(1);
		expect(command.getSceneId()).toBe("imported");

		const created = editor.scenes.getActiveScene();
		expect(created.id).toBe("imported");
		expect(created.isMain).toBe(false);
		expect(created.name).toBe("Imported edit");
		expect(created.createdAt).toBeInstanceOf(Date);
		expect(created.tracks.main.elements).toHaveLength(
			tracks().main.elements.length,
		);
	});

	test("undo removes the scene and returns to the scene that was active", () => {
		const { editor } = executeImport();
		expect(editor.scenes.getActiveScene().id).toBe("imported");

		editor.command.undo();

		expect(editor.scenes.getScenes().map((scene) => scene.id)).toEqual([
			"scene_1",
		]);
		expect(editor.scenes.getActiveScene().id).toBe("scene_1");
	});

	test("redo adds the scene again and makes it active", () => {
		const { editor } = executeImport();
		editor.command.undo();

		editor.command.redo();

		expect(editor.scenes.getScenes().map((scene) => scene.id)).toEqual([
			"scene_1",
			"imported",
		]);
		expect(editor.scenes.getActiveScene().id).toBe("imported");
		expect(editor.scenes.getActiveScene().isMain).toBe(false);
	});
});
