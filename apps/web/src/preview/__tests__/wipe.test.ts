import { describe, expect, test } from "bun:test";
import { DEFAULT_GRID_CONFIG } from "@/guides/grid";
import { selectPersistedPreviewState, usePreviewStore } from "../preview-store";
import { clampWipe, wipeClipPath, wipeFromPointer } from "../wipe";

describe("clampWipe", () => {
	test("clamps below the minimum", () => {
		expect(clampWipe({ value: -1 })).toBe(0.02);
	});

	test("keeps an in-range value", () => {
		expect(clampWipe({ value: 0.5 })).toBe(0.5);
	});

	test("clamps above the maximum", () => {
		expect(clampWipe({ value: 2 })).toBe(0.98);
	});

	test("falls back to the default for NaN", () => {
		expect(clampWipe({ value: Number.NaN })).toBe(0.5);
	});
});

describe("wipeFromPointer", () => {
	test("maps the middle of the mount to the default position", () => {
		expect(wipeFromPointer({ clientX: 300, left: 100, width: 400 })).toBe(0.5);
	});

	test("clamps a pointer at the left edge", () => {
		expect(wipeFromPointer({ clientX: 100, left: 100, width: 400 })).toBe(0.02);
	});

	test("clamps a pointer past the right edge", () => {
		expect(wipeFromPointer({ clientX: 900, left: 100, width: 400 })).toBe(0.98);
	});

	test("falls back to the default for a zero-width mount", () => {
		expect(wipeFromPointer({ clientX: 300, left: 100, width: 0 })).toBe(0.5);
	});
});

describe("wipeClipPath", () => {
	test("keeps a quarter of the width", () => {
		expect(wipeClipPath({ wipe: 0.25 })).toBe("inset(0 75.00% 0 0)");
	});

	test("keeps half of the width", () => {
		expect(wipeClipPath({ wipe: 0.5 })).toBe("inset(0 50.00% 0 0)");
	});

	test("keeps almost all of the width", () => {
		expect(wipeClipPath({ wipe: 0.98 })).toBe("inset(0 2.00% 0 0)");
	});
});

describe("preview store wipe", () => {
	test("turning split on turns compare off", () => {
		usePreviewStore.setState({ showOriginal: true, wipe: null });

		usePreviewStore.getState().setWipe({ value: 0.5 });

		expect(usePreviewStore.getState().wipe).toBe(0.5);
		expect(usePreviewStore.getState().showOriginal).toBe(false);
	});

	test("turning compare on turns split off", () => {
		usePreviewStore.setState({ showOriginal: false, wipe: 0.5 });

		usePreviewStore.getState().setShowOriginal({ value: true });

		expect(usePreviewStore.getState().showOriginal).toBe(true);
		expect(usePreviewStore.getState().wipe).toBeNull();
	});

	test("wipe is session-only and never persisted", () => {
		const state = {
			activeGuide: null,
			overlays: {},
			gridConfig: DEFAULT_GRID_CONFIG,
			snapToAxis: true,
			wipe: 0.42,
		};

		const persisted = selectPersistedPreviewState({ state });

		expect(persisted).not.toHaveProperty("wipe");
	});
});
