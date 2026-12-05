import { describe, expect, test } from "bun:test";
import { getDefaultShortcuts } from "../../definitions";
import {
	decodePersistedKeybindingsState,
	migratePersistedKeybindingsState,
} from "../persistence";

describe("Cmd/Ctrl+B split", () => {
	test("default shortcuts bind both s and ctrl+b to split", () => {
		const shortcuts = getDefaultShortcuts();

		expect(shortcuts.get("ctrl+b")).toBe("split");
		expect(shortcuts.get("s")).toBe("split");
	});

	test("migrating from v7 adds ctrl+b -> split", () => {
		const migrated = migratePersistedKeybindingsState({
			state: { keybindings: { s: "split" }, isCustomized: true },
			fromVersion: 7,
		});

		const decoded = decodePersistedKeybindingsState({ state: migrated });
		expect(decoded).not.toBeNull();
		if (!decoded) throw new Error("Expected migrated keybindings to decode");

		expect(decoded.keybindings.get("ctrl+b")).toBe("split");
		expect(decoded.keybindings.get("s")).toBe("split");
	});

	test("migrating from v7 keeps an existing ctrl+b binding", () => {
		const migrated = migratePersistedKeybindingsState({
			state: {
				keybindings: { "ctrl+b": "toggle-snapping" },
				isCustomized: true,
			},
			fromVersion: 7,
		});

		const decoded = decodePersistedKeybindingsState({ state: migrated });
		expect(decoded).not.toBeNull();
		if (!decoded) throw new Error("Expected migrated keybindings to decode");

		expect(decoded.keybindings.get("ctrl+b")).toBe("toggle-snapping");
	});
});
