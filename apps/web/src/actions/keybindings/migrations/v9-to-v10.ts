import { getPersistedKeybindingsState } from "../persisted-state";

// CapCut's bookmark and multi-selection shortcuts. Each one is only added when
// the user has not bound that key themselves; an existing binding always wins.
const NEW_DEFAULT_KEYBINDINGS: Record<string, string> = {
	m: "toggle-bookmark",
	"shift+m": "toggle-elements-muted-selected",
	"shift+h": "toggle-elements-visibility-selected",
	"ctrl+shift+f": "freeze-frame",
	"ctrl+shift+a": "deselect-all",
};

export function v9ToV10({ state }: { state: unknown }): unknown {
	const v9 = getPersistedKeybindingsState({ state });
	if (!v9) return state;
	const keybindings = { ...v9.keybindings };

	for (const [key, action] of Object.entries(NEW_DEFAULT_KEYBINDINGS)) {
		if (keybindings[key] === undefined) {
			keybindings[key] = action;
		}
	}

	return { ...v9, keybindings };
}
