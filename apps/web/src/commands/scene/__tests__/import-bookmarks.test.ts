import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { EditorCore } from "@/core";
import { fakeEditor } from "@/editing/__tests__/fixtures";
import type { Bookmark } from "@/timeline";
import { mediaTime, TICKS_PER_SECOND } from "@/wasm";
import { ImportBookmarksCommand } from "../import-bookmarks";

function bookmark({
	seconds,
	note,
}: {
	seconds: number;
	note: string;
}): Bookmark {
	return { time: mediaTime({ ticks: seconds * TICKS_PER_SECOND }), note };
}

function mount({ bookmarks }: { bookmarks: Bookmark[] }) {
	const { editor } = fakeEditor();
	spyOn(EditorCore, "getInstance").mockReturnValue(editor);
	editor.scenes.setScenes({
		scenes: editor.scenes.getScenes().map((scene) => ({ ...scene, bookmarks })),
	});
	return editor;
}

afterEach(() => {
	EditorCore.reset();
});

describe("ImportBookmarksCommand", () => {
	test("adds the imported comments and undo restores the previous list", () => {
		const original = [bookmark({ seconds: 0, note: "Shot" })];
		const editor = mount({ bookmarks: original });
		const snapshot = structuredClone(original);

		editor.command.execute({
			command: new ImportBookmarksCommand({
				bookmarks: [
					{ time: 10 * TICKS_PER_SECOND, note: "Second" },
					{ time: 2 * TICKS_PER_SECOND, note: "First" },
				],
			}),
		});

		expect(editor.scenes.getActiveScene().bookmarks).toEqual([
			bookmark({ seconds: 0, note: "Shot" }),
			bookmark({ seconds: 2, note: "First" }),
			bookmark({ seconds: 10, note: "Second" }),
		]);

		editor.command.undo();

		expect(editor.scenes.getActiveScene().bookmarks).toEqual(snapshot);
	});
});
