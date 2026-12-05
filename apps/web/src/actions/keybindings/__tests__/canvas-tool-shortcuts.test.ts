import { describe, expect, test } from "bun:test";
import { getDefaultShortcuts } from "../../definitions";
import {
	decodePersistedKeybindingsState,
	migratePersistedKeybindingsState,
} from "../persistence";

describe("Canvas tool shortcuts", () => {
	test("default shortcuts bind v to move and h to hand", () => {
		const shortcuts = getDefaultShortcuts();

		expect(shortcuts.get("v")).toBe("canvas-tool-move");
		expect(shortcuts.get("h")).toBe("canvas-tool-hand");
	});

	test("migrating from v8 adds v -> move and h -> hand", () => {
		const migrated = migratePersistedKeybindingsState({
			state: { keybindings: { s: "split" }, isCustomized: true },
			fromVersion: 8,
		});

		const decoded = decodePersistedKeybindingsState({ state: migrated });
		expect(decoded).not.toBeNull();
		if (!decoded) throw new Error("Expected migrated keybindings to decode");

		expect(decoded.keybindings.get("v")).toBe("canvas-tool-move");
		expect(decoded.keybindings.get("h")).toBe("canvas-tool-hand");
		expect(decoded.keybindings.get("s")).toBe("split");
	});

	test("migrating from an older version also adds the canvas tools", () => {
		const migrated = migratePersistedKeybindingsState({
			state: { keybindings: { s: "split" }, isCustomized: true },
			fromVersion: 7,
		});

		const decoded = decodePersistedKeybindingsState({ state: migrated });
		expect(decoded).not.toBeNull();
		if (!decoded) throw new Error("Expected migrated keybindings to decode");

		expect(decoded.keybindings.get("v")).toBe("canvas-tool-move");
		expect(decoded.keybindings.get("h")).toBe("canvas-tool-hand");
		expect(decoded.keybindings.get("ctrl+b")).toBe("split");
	});

	test("migrating from v8 keeps v and h bindings the user already has", () => {
		const migrated = migratePersistedKeybindingsState({
			state: {
				keybindings: { v: "paste-copied", h: "toggle-snapping" },
				isCustomized: true,
			},
			fromVersion: 8,
		});

		const decoded = decodePersistedKeybindingsState({ state: migrated });
		expect(decoded).not.toBeNull();
		if (!decoded) throw new Error("Expected migrated keybindings to decode");

		expect(decoded.keybindings.get("v")).toBe("paste-copied");
		expect(decoded.keybindings.get("h")).toBe("toggle-snapping");
	});
});
