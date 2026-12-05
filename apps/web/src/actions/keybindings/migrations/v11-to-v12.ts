import { getPersistedKeybindingsState } from "../persisted-state";

// Kdenlive / Shotcut's clip-edge jump and cut, plus the bookmark jumps and the
// two actions that had no key. A key is only added when the user has not bound
// it themselves; an existing binding always wins.
const NEW_DEFAULT_KEYBINDINGS: Record<string, string> = {
	"ctrl+x": "cut-selected",
	down: "goto-next-clip-edge",
	up: "goto-previous-clip-edge",
	"shift+down": "goto-next-bookmark",
	"shift+up": "goto-previous-bookmark",
	"shift+r": "toggle-ripple-editing",
	"shift+space": "stop-playback",
};

export function v11ToV12({ state }: { state: unknown }): unknown {
	const v11 = getPersistedKeybindingsState({ state });
	if (!v11) return state;
	const keybindings = { ...v11.keybindings };

	for (const [key, action] of Object.entries(NEW_DEFAULT_KEYBINDINGS)) {
		if (keybindings[key] === undefined) {
			keybindings[key] = action;
		}
	}

	return { ...v11, keybindings };
}
