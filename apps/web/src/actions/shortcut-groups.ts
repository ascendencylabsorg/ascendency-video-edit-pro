import { ACTIONS } from "./definitions";

export const SHORTCUT_GROUPS = [
	{ id: "global", label: "Global" },
	{ id: "timeline", label: "Timeline" },
	{ id: "canvas", label: "Canvas" },
] as const;

export type ShortcutGroupId = (typeof SHORTCUT_GROUPS)[number]["id"];

// g62 put the Move and Hand canvas tools in the "controls" category, so that
// category is the canvas group's category rather than a global one.
const CANVAS_TOOL_CATEGORY = ACTIONS["canvas-tool-move"].category;

/**
 * Map a raw action category to the group it is listed under in the shortcut
 * sheet. Unknown categories fall back to "global" so nothing goes missing.
 */
export function shortcutGroupOf({
	category,
}: {
	category: string;
}): ShortcutGroupId {
	if (
		category === CANVAS_TOOL_CATEGORY ||
		category.includes("canvas") ||
		category.includes("preview")
	) {
		return "canvas";
	}

	switch (category) {
		case "editing":
		case "selection":
		case "timeline":
			return "timeline";
		default:
			return "global";
	}
}
