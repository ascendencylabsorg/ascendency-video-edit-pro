import { describe, expect, test } from "bun:test";
import { bookmarksForAgent } from "@/ai/bridge/bookmarks";
import { AGENT_TOOLS, TOOL_DESCRIPTIONS } from "@/ai/bridge/protocol";

describe("bookmarks for the agent", () => {
	test("sorts oldest first, converts ticks to seconds and defaults note and color to null", () => {
		const bookmarks = [
			{ time: 240_000, note: "B" },
			{ time: 0, color: "#A78BFA" },
		];
		expect(bookmarksForAgent({ bookmarks })).toEqual([
			{ seconds: 0, note: null, color: "#A78BFA" },
			{ seconds: 2, note: "B", color: null },
		]);
	});

	test("rounds a single tick down to three decimals", () => {
		expect(bookmarksForAgent({ bookmarks: [{ time: 1 }] })).toEqual([
			{ seconds: 0, note: null, color: null },
		]);
	});

	test("returns nothing for a scene without bookmarks", () => {
		expect(bookmarksForAgent({ bookmarks: [] })).toEqual([]);
	});

	test("leaves the editor's bookmark list untouched", () => {
		const bookmarks = [
			{ time: 240_000, note: "B" },
			{ time: 0, color: "#A78BFA" },
		];
		bookmarksForAgent({ bookmarks });
		expect(bookmarks).toEqual([
			{ time: 240_000, note: "B" },
			{ time: 0, color: "#A78BFA" },
		]);
	});

	test("is published as the last agent tool with a read-only description", () => {
		expect(AGENT_TOOLS.at(-1)).toBe("list_bookmarks");
		expect(TOOL_DESCRIPTIONS.list_bookmarks).toContain("Read-only");
	});
});
