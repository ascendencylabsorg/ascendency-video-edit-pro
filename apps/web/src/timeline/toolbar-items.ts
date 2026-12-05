import type { TimelineElement } from "@/timeline/types";

/**
 * The contextual toolbar buttons, in the order they are rendered.
 * Kept here so visibility rules and the toolbar itself cannot drift apart.
 */
export const TOOLBAR_ITEM_ORDER = [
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
] as const;

export type ToolbarItemId = (typeof TOOLBAR_ITEM_ORDER)[number];

/** The toolbar separator sits just before this item. */
export const TOOLBAR_SEPARATOR_BEFORE: ToolbarItemId = "toggle-bookmark";

/** The edit list does not depend on what is selected, so it shows for every selection kind. */
const ALWAYS_VISIBLE_ITEMS: ReadonlySet<ToolbarItemId> = new Set(["history"]);

/** Split works on the elements under the playhead, bookmarks on the playhead time. */
const NO_SELECTION_ITEMS: ReadonlySet<ToolbarItemId> = new Set([
	"split",
	"split-left",
	"split-right",
	"toggle-bookmark",
]);

const MULTI_SELECTION_ITEMS: ReadonlySet<ToolbarItemId> = new Set([
	"split",
	"split-left",
	"split-right",
	"duplicate-selected",
	"delete-selected",
]);

/** Freeze frame only makes a still from a video clip. */
const FREEZE_FRAME_TYPES: ReadonlySet<TimelineElement["type"]> = new Set([
	"video",
]);

/** Source audio is extracted or recovered from video, and inspected on audio. */
const SOURCE_AUDIO_TYPES: ReadonlySet<TimelineElement["type"]> = new Set([
	"video",
	"audio",
]);

function isVisibleForElementType({
	item,
	type,
}: {
	item: ToolbarItemId;
	type: TimelineElement["type"] | undefined;
}): boolean {
	if (item === "freeze-frame") {
		return type !== undefined && FREEZE_FRAME_TYPES.has(type);
	}

	if (item === "toggle-source-audio") {
		return type !== undefined && SOURCE_AUDIO_TYPES.has(type);
	}

	return true;
}

/**
 * Which toolbar items apply to the current selection. Items are hidden rather
 * than disabled, so every returned item still needs its own disabled logic.
 */
export function visibleToolbarItems({
	selection,
}: {
	selection: { count: number; type?: TimelineElement["type"] };
}): ToolbarItemId[] {
	const { count, type } = selection;

	if (count === 0) {
		return TOOLBAR_ITEM_ORDER.filter(
			(item) => NO_SELECTION_ITEMS.has(item) || ALWAYS_VISIBLE_ITEMS.has(item),
		);
	}

	if (count > 1) {
		return TOOLBAR_ITEM_ORDER.filter(
			(item) =>
				MULTI_SELECTION_ITEMS.has(item) || ALWAYS_VISIBLE_ITEMS.has(item),
		);
	}

	return TOOLBAR_ITEM_ORDER.filter((item) =>
		isVisibleForElementType({ item, type }),
	);
}
