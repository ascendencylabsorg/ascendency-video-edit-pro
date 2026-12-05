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

describe("More CapCut shortcuts", () => {
	test("defaults bind the seven new keys", () => {
		const shortcuts = getDefaultShortcuts();

		expect(shortcuts.get("ctrl+x")).toBe("cut-selected");
		expect(shortcuts.get("down")).toBe("goto-next-clip-edge");
		expect(shortcuts.get("up")).toBe("goto-previous-clip-edge");
		expect(shortcuts.get("shift+down")).toBe("goto-next-bookmark");
		expect(shortcuts.get("shift+up")).toBe("goto-previous-bookmark");
		expect(shortcuts.get("shift+r")).toBe("toggle-ripple-editing");
		expect(shortcuts.get("shift+space")).toBe("stop-playback");
	});

	test("the default sheet has 41 keys", () => {
		expect(getDefaultShortcuts().size).toBe(41);
	});

	test("migrating from v11 adds down when it is unbound", () => {
		const migrated = migratePersistedKeybindingsState({
			state: { keybindings: { s: "split" }, isCustomized: true },
			fromVersion: 11,
		});

		const decoded = decodedOrThrow({ state: migrated });
		expect(decoded.keybindings.get("down")).toBe("goto-next-clip-edge");
		expect(decoded.keybindings.get("ctrl+x")).toBe("cut-selected");
		expect(decoded.keybindings.get("shift+space")).toBe("stop-playback");
		expect(decoded.keybindings.get("s")).toBe("split");
	});

	test("migrating from v11 keeps a down binding the user already has", () => {
		const migrated = migratePersistedKeybindingsState({
			state: { keybindings: { down: "split" }, isCustomized: true },
			fromVersion: 11,
		});

		const decoded = decodedOrThrow({ state: migrated });
		expect(decoded.keybindings.get("down")).toBe("split");
		expect(decoded.keybindings.get("up")).toBe("goto-previous-clip-edge");
	});
});
