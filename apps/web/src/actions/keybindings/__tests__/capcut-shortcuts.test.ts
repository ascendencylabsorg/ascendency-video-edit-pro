import { describe, expect, test } from "bun:test";
import { getDefaultShortcuts } from "../../definitions";
import {
	decodePersistedKeybindingsState,
	migratePersistedKeybindingsState,
} from "../persistence";

function decodedOrThrow({ state }: { state: unknown }) {
	const decoded = decodePersistedKeybindingsState({ state });
	if (!decoded) throw new Error("Expected migrated keybindings to decode");
	return decoded;
}

describe("CapCut bookmark and selection shortcuts", () => {
	test("defaults bind m, shift+m, shift+h, ctrl+shift+f and ctrl+shift+a", () => {
		const shortcuts = getDefaultShortcuts();

		expect(shortcuts.get("m")).toBe("toggle-bookmark");
		expect(shortcuts.get("shift+m")).toBe("toggle-elements-muted-selected");
		expect(shortcuts.get("shift+h")).toBe(
			"toggle-elements-visibility-selected",
		);
		expect(shortcuts.get("ctrl+shift+f")).toBe("freeze-frame");
		expect(shortcuts.get("ctrl+shift+a")).toBe("deselect-all");
	});

	test("migrating from v9 adds the new keys when they are free", () => {
		const migrated = migratePersistedKeybindingsState({
			state: { keybindings: { s: "split" }, isCustomized: true },
			fromVersion: 9,
		});

		const decoded = decodedOrThrow({ state: migrated });
		expect(decoded.keybindings.get("m")).toBe("toggle-bookmark");
		expect(decoded.keybindings.get("shift+m")).toBe(
			"toggle-elements-muted-selected",
		);
		expect(decoded.keybindings.get("shift+h")).toBe(
			"toggle-elements-visibility-selected",
		);
		expect(decoded.keybindings.get("ctrl+shift+f")).toBe("freeze-frame");
		expect(decoded.keybindings.get("ctrl+shift+a")).toBe("deselect-all");
		expect(decoded.keybindings.get("s")).toBe("split");
	});

	test("migrating from v9 keeps m bound to the user's own action", () => {
		const migrated = migratePersistedKeybindingsState({
			state: { keybindings: { m: "toggle-play" }, isCustomized: true },
			fromVersion: 9,
		});

		const decoded = decodedOrThrow({ state: migrated });
		expect(decoded.keybindings.get("m")).toBe("toggle-play");
		expect(decoded.keybindings.get("shift+m")).toBe(
			"toggle-elements-muted-selected",
		);
	});

	test("migrating from an older version also adds the new keys", () => {
		const migrated = migratePersistedKeybindingsState({
			state: { keybindings: { v: "paste-copied" }, isCustomized: true },
			fromVersion: 8,
		});

		const decoded = decodedOrThrow({ state: migrated });
		expect(decoded.keybindings.get("m")).toBe("toggle-bookmark");
		expect(decoded.keybindings.get("v")).toBe("paste-copied");
		expect(decoded.keybindings.get("h")).toBe("canvas-tool-hand");
	});
});
