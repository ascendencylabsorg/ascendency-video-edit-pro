import { describe, expect, test } from "bun:test";
import { getDefaultShortcuts } from "../../definitions";
import {
	decodePersistedKeybindingsState,
	migratePersistedKeybindingsState,
} from "../persistence";

describe("Preview axis shortcut", () => {
	test("default shortcuts bind shift+s to toggle-preview-axis", () => {
		expect(getDefaultShortcuts().get("shift+s")).toBe("toggle-preview-axis");
	});

	test("migrating from v10 adds shift+s when it is unbound", () => {
		const migrated = migratePersistedKeybindingsState({
			state: { keybindings: { s: "split" }, isCustomized: true },
			fromVersion: 10,
		});

		const decoded = decodePersistedKeybindingsState({ state: migrated });
		expect(decoded).not.toBeNull();
		if (!decoded) throw new Error("Expected migrated keybindings to decode");

		expect(decoded.keybindings.get("shift+s")).toBe("toggle-preview-axis");
		expect(decoded.keybindings.get("s")).toBe("split");
	});

	test("migrating from v10 keeps a shift+s binding the user already has", () => {
		const migrated = migratePersistedKeybindingsState({
			state: {
				keybindings: { "shift+s": "toggle-snapping" },
				isCustomized: true,
			},
			fromVersion: 10,
		});

		const decoded = decodePersistedKeybindingsState({ state: migrated });
		expect(decoded).not.toBeNull();
		if (!decoded) throw new Error("Expected migrated keybindings to decode");

		expect(decoded.keybindings.get("shift+s")).toBe("toggle-snapping");
	});
});
