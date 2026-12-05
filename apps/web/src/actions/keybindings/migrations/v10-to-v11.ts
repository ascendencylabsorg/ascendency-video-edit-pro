import { getPersistedKeybindingsState } from "../persisted-state";

// CapCut's magnetic attach shortcut. It is only added when the user has not
// bound that key themselves; an existing binding always wins.
const NEW_DEFAULT_KEYBINDINGS: Record<string, string> = {
	"shift+s": "toggle-preview-axis",
};

export function v10ToV11({ state }: { state: unknown }): unknown {
	const v10 = getPersistedKeybindingsState({ state });
	if (!v10) return state;
	const keybindings = { ...v10.keybindings };

	for (const [key, action] of Object.entries(NEW_DEFAULT_KEYBINDINGS)) {
		if (keybindings[key] === undefined) {
			keybindings[key] = action;
		}
	}

	return { ...v10, keybindings };
}
