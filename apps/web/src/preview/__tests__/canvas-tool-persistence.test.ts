import { describe, expect, test } from "bun:test";
import { DEFAULT_GRID_CONFIG } from "@/guides/grid";
import { selectPersistedPreviewState } from "../preview-store";

describe("preview store persistence", () => {
	test("canvas tool is session-only and never persisted", () => {
		const state = {
			activeGuide: null,
			overlays: { safeZones: true },
			gridConfig: DEFAULT_GRID_CONFIG,
			canvasTool: "hand" as const,
			snapToAxis: false,
		};

		const persisted = selectPersistedPreviewState({ state });

		expect(persisted).not.toHaveProperty("canvasTool");
		expect(persisted.snapToAxis).toBe(false);
		expect(Object.keys(persisted).sort()).toEqual([
			"activeGuide",
			"gridConfig",
			"overlays",
			"snapToAxis",
		]);
	});
});
