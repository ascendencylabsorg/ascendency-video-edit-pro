import { getPersistedKeybindingsState } from "../persisted-state";

export function v8ToV9({ state }: { state: unknown }): unknown {
	const v8 = getPersistedKeybindingsState({ state });
	if (!v8) return state;
	const keybindings = { ...v8.keybindings };

	// Add the Move (V) and Hand (H) canvas tools for users who have not bound
	// those keys themselves. An existing binding always wins.
	if (keybindings.v === undefined) {
		keybindings.v = "canvas-tool-move";
	}
	if (keybindings.h === undefined) {
		keybindings.h = "canvas-tool-hand";
	}

	return { ...v8, keybindings };
}
