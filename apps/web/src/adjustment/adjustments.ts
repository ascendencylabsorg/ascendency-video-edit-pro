import { effectsRegistry } from "@/effects";
import type { EffectDefinition } from "@/effects/types";

/** The grades that make sense as a clip covering everything under it, in CapCut order. */
export const ADJUSTMENT_TYPES = ["colour-adjust", "curves", "hsl"] as const;

/**
 * An adjustment layer is an effect-only clip on its own lane, so the types it
 * offers are ordinary effects. Ones that need a video source are left out by
 * never being listed here; an unregistered effect is skipped.
 */
export function adjustmentDefinitions(): EffectDefinition[] {
	const definitions: EffectDefinition[] = [];
	for (const type of ADJUSTMENT_TYPES) {
		const definition = effectsRegistry.get(type);
		if (definition) definitions.push(definition);
	}
	return definitions;
}
