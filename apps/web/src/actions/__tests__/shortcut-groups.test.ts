import { describe, expect, test } from "bun:test";
import { ACTIONS } from "../definitions";
import { SHORTCUT_GROUPS, shortcutGroupOf } from "../shortcut-groups";

const GROUP_IDS = SHORTCUT_GROUPS.map((group) => group.id);

describe("SHORTCUT_GROUPS", () => {
	test("lists the three CapCut groups in order", () => {
		expect(SHORTCUT_GROUPS.map((group) => group.id)).toEqual([
			"global",
			"timeline",
			"canvas",
		]);
		expect(SHORTCUT_GROUPS.map((group) => group.label)).toEqual([
			"Global",
			"Timeline",
			"Canvas",
		]);
	});
});

describe("shortcutGroupOf", () => {
	test("maps every category used by an action to a known group", () => {
		for (const action of Object.values(ACTIONS)) {
			expect(GROUP_IDS).toContain(
				shortcutGroupOf({ category: action.category }),
			);
		}
	});

	test("playback is global", () => {
		expect(shortcutGroupOf({ category: "playback" })).toBe("global");
	});

	test("editing is timeline", () => {
		expect(shortcutGroupOf({ category: "editing" })).toBe("timeline");
	});

	test("the canvas tool category is canvas", () => {
		expect(
			shortcutGroupOf({ category: ACTIONS["canvas-tool-move"].category }),
		).toBe("canvas");
		expect(
			shortcutGroupOf({ category: ACTIONS["canvas-tool-hand"].category }),
		).toBe("canvas");
	});

	test("categories naming the canvas or preview are canvas", () => {
		expect(shortcutGroupOf({ category: "canvas" })).toBe("canvas");
		expect(shortcutGroupOf({ category: "preview" })).toBe("canvas");
	});

	test("unknown categories are global", () => {
		expect(shortcutGroupOf({ category: "unknown" })).toBe("global");
	});
});
