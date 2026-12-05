/**
 * The transition presets this editor offers, as an agent reads them: identity,
 * category, a default duration in seconds and whether the transition overlaps
 * the two clips. Pure and dependency-free so the bridge can answer the read-only
 * list_transition_presets tool without touching the editor or the wasm engine.
 *
 * Presets keep the order they are given in. Each entry is a fresh object: only
 * the fields below are copied, so engine params never reach the agent.
 */
const TICKS_PER_SECOND = 120_000;

function toSeconds({ ticks }: { ticks: number }): number {
	return Math.round((ticks / TICKS_PER_SECOND) * 1000) / 1000;
}

export function transitionPresetsForAgent({
	presets,
}: {
	presets: readonly {
		id: string;
		name: string;
		category: string;
		defaultDuration: number;
		isOverlap: boolean;
	}[];
}): {
	id: string;
	name: string;
	category: string;
	defaultSeconds: number;
	overlap: boolean;
}[] {
	return presets.map((preset) => ({
		id: preset.id,
		name: preset.name,
		category: preset.category,
		defaultSeconds: toSeconds({ ticks: preset.defaultDuration }),
		overlap: preset.isOverlap,
	}));
}
