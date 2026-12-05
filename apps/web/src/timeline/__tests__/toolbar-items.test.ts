import { expect, test } from "bun:test";
import type { TimelineElement } from "@/timeline";
import {
	type ToolbarItemId,
	visibleToolbarItems,
} from "@/timeline/toolbar-items";

const ALL_ITEMS: ToolbarItemId[] = [
	"split",
	"split-left",
	"split-right",
	"toggle-source-audio",
	"duplicate-selected",
	"freeze-frame",
	"delete-selected",
	"toggle-bookmark",
	"graph-editor",
	"history",
];

const VISUAL_ITEMS = ALL_ITEMS.filter(
	(item) => item !== "freeze-frame" && item !== "toggle-source-audio",
);

test("shows only split and bookmark with nothing selected", () => {
	expect(visibleToolbarItems({ selection: { count: 0 } })).toEqual([
		"split",
		"split-left",
		"split-right",
		"toggle-bookmark",
		"history",
	]);
});

test("shows history with nothing selected", () => {
	expect(visibleToolbarItems({ selection: { count: 0 } })).toContain("history");
});

test("shows history for one video clip", () => {
	expect(
		visibleToolbarItems({ selection: { count: 1, type: "video" } }),
	).toContain("history");
});

test("shows every item for one video clip", () => {
	expect(
		visibleToolbarItems({ selection: { count: 1, type: "video" } }),
	).toEqual(ALL_ITEMS);
});

test("hides freeze frame for one audio clip", () => {
	expect(
		visibleToolbarItems({ selection: { count: 1, type: "audio" } }),
	).toEqual(ALL_ITEMS.filter((item) => item !== "freeze-frame"));
});

test("hides freeze frame and source audio for one image clip", () => {
	expect(
		visibleToolbarItems({ selection: { count: 1, type: "image" } }),
	).toEqual(VISUAL_ITEMS);
});

for (const type of [
	"text",
	"graphic",
	"sticker",
	"effect",
] satisfies TimelineElement["type"][]) {
	test(`hides freeze frame and source audio for one ${type} clip`, () => {
		expect(visibleToolbarItems({ selection: { count: 1, type } })).toEqual(
			VISUAL_ITEMS,
		);
	});
}

test("shows only the split group, duplicate, delete and history for many clips", () => {
	expect(visibleToolbarItems({ selection: { count: 2 } })).toEqual([
		"split",
		"split-left",
		"split-right",
		"duplicate-selected",
		"delete-selected",
		"history",
	]);
});
