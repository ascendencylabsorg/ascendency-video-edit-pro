import { effectsRegistry } from "../registry";
import { blurEffectDefinition } from "./blur";
import { cinematicLookEffectDefinition } from "./cinematic-look";
import { backgroundEffectDefinition } from "./background";
import { finishingEffectDefinition } from "./finishing";
import { hslEffectDefinition } from "./hsl";

const defaultEffects = [
	blurEffectDefinition,
	cinematicLookEffectDefinition,
	backgroundEffectDefinition,
	finishingEffectDefinition,
	hslEffectDefinition,
];

export function registerDefaultEffects(): void {
	for (const definition of defaultEffects) {
		if (effectsRegistry.has(definition.type)) {
			continue;
		}
		effectsRegistry.register({
			key: definition.type,
			definition,
		});
	}
}
