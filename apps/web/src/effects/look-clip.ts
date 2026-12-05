import type { LookDefinition } from "@/colour/looks";
import { lookKey } from "@/colour/looks";
import { LOOK_EFFECT_TYPE } from "@/editing/constants";
import { buildEffectElement } from "@/timeline/element-utils";
import type { MediaTime } from "@/wasm";

/** A standalone filter clip: one look baked into an effect layer at full strength. */
export function buildLookClip({
	look,
	startTime,
}: {
	look: LookDefinition;
	startTime: MediaTime;
}) {
	const base = buildEffectElement({ effectType: LOOK_EFFECT_TYPE, startTime });
	return {
		...base,
		name: look.name,
		params: { ...base.params, look: lookKey(look), strength: 1 },
	};
}
