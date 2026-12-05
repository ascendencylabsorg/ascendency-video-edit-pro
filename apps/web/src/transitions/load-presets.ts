import { listTransitionPresets } from "opencut-wasm";
import { parsePresets } from "./presets";
import type { TransitionPreset } from "./types";

/*
 * Kept apart from presets.ts so its pure helpers (and their tests) never load
 * the wasm bundle. A static import, like every other opencut-wasm import: a
 * require() of the async wasm module does not expose its functions under the
 * bundler.
 */

let cachedPresets: TransitionPreset[] | null = null;
let hasWarned = false;

/** The engine's presets, loaded once. Missing wasm or GPU is an empty list. */
export function loadTransitionPresets(): TransitionPreset[] {
	if (cachedPresets) return cachedPresets;

	try {
		cachedPresets = parsePresets(listTransitionPresets());
		return cachedPresets;
	} catch (error) {
		if (!hasWarned) {
			hasWarned = true;
			console.warn("Transition presets unavailable", error);
		}
		cachedPresets = [];
		return cachedPresets;
	}
}
