import { getPersistedKeybindingsState } from "../persisted-state";

export function v7ToV8({ state }: { state: unknown }): unknown {
	const v7 = getPersistedKeybindingsState({ state });
	if (!v7) return state;
	const keybindings = { ...v7.keybindings };

	// Add CapCut's Cmd/Ctrl+B split shortcut for users who have not bound it
	// themselves. An existing binding always wins.
	if (keybindings["ctrl+b"] === undefined) {
		keybindings["ctrl+b"] = "split";
	}

	return { ...v7, keybindings };
}
