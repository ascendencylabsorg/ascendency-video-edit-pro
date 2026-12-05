import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { EditorCore } from "@/core";
import { fakeEditor } from "@/editing/__tests__/fixtures";
import type { Bookmark } from "@/timeline";
import { mediaTime, TICKS_PER_SECOND } from "@/wasm";
import { ClearBookmarksCommand } from "../clear-bookmarks";

function bookmark({ seconds, note }: { seconds: number; note: string }): Bookmark {
	return { time: mediaTime({ ticks: seconds * TICKS_PER_SECOND }), note };
}

function mount({ bookmarks }: { bookmarks: Bookmark[] }) {
	const { editor } = fakeEditor();
	spyOn(EditorCore, "getInstance").mockReturnValue(editor);
	editor.scenes.setScenes({
		scenes: editor.scenes
			.getScenes()
			.map((scene) => ({ ...scene, bookmarks })),
	});
	return editor;
}

afterEach(() => {
	EditorCore.reset();
});

describe("ClearBookmarksCommand", () => {
	test("removes every bookmark and counts them", () => {
		const editor = mount({
			bookmarks: [
				bookmark({ seconds: 0, note: "Shot" }),
				bookmark({ seconds: 1, note: "Beat" }),
				bookmark({ seconds: 2, note: "Shot" }),
			],
		});
		const command = new ClearBookmarksCommand();

		editor.command.execute({ command });

		expect(editor.scenes.getActiveScene().bookmarks).toEqual([]);
		expect(command.getRemovedCount()).toBe(3);
	});

	test("keeps bookmarks whose note does not match", () => {
		const editor = mount({
			bookmarks: [
				bookmark({ seconds: 0, note: "Shot" }),
				bookmark({ seconds: 1, note: "Beat" }),
				bookmark({ seconds: 2, note: "Shot" }),
			],
		});
		const command = new ClearBookmarksCommand({ note: "Shot" });

		editor.command.execute({ command });

		expect(editor.scenes.getActiveScene().bookmarks).toEqual([
			bookmark({ seconds: 1, note: "Beat" }),
		]);
		expect(command.getRemovedCount()).toBe(2);
	});

	test("undo restores the exact original bookmarks", () => {
		const original = [
			bookmark({ seconds: 0, note: "Shot" }),
			bookmark({ seconds: 1, note: "Beat" }),
			bookmark({ seconds: 2, note: "Shot" }),
		];
		const editor = mount({ bookmarks: original });
		const snapshot = structuredClone(original);

		editor.command.execute({ command: new ClearBookmarksCommand() });
		expect(editor.scenes.getActiveScene().bookmarks).toEqual([]);

		editor.command.undo();

		expect(editor.scenes.getActiveScene().bookmarks).toEqual(snapshot);
	});

	test("clears nothing on an empty scene without throwing", () => {
		const editor = mount({ bookmarks: [] });
		const command = new ClearBookmarksCommand();

		expect(() => editor.command.execute({ command })).not.toThrow();
		expect(command.getRemovedCount()).toBe(0);
		expect(editor.scenes.getActiveScene().bookmarks).toEqual([]);
	});
});
