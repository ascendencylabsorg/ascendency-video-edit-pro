import { effectsRegistry } from "../registry";
import { blurEffectDefinition } from "./blur";
import { cinematicLookEffectDefinition } from "./cinematic-look";
import { backgroundEffectDefinition } from "./background";
import { relightEffectDefinition } from "./relight";
import { finishingEffectDefinition } from "./finishing";
import { hslEffectDefinition } from "./hsl";
import { curvesEffectDefinition } from "./curves";
import { colourAdjustEffectDefinition } from "./colour-adjust";
import { denoiseEffectDefinition } from "./denoise";
import {
	invertEffectDefinition,
	kaleidoscopeEffectDefinition,
	mirrorEffectDefinition,
	pixelateEffectDefinition,
	posterizeEffectDefinition,
	rgbSplitEffectDefinition,
	thresholdEffectDefinition,
} from "./stylise";
import { chromaKeyEffectDefinition } from "./chroma-key";

const defaultEffects = [
	blurEffectDefinition,
	cinematicLookEffectDefinition,
	backgroundEffectDefinition,
	relightEffectDefinition,
	finishingEffectDefinition,
	hslEffectDefinition,
	curvesEffectDefinition,
	colourAdjustEffectDefinition,
	denoiseEffectDefinition,
	mirrorEffectDefinition,
	pixelateEffectDefinition,
	rgbSplitEffectDefinition,
	invertEffectDefinition,
	posterizeEffectDefinition,
	thresholdEffectDefinition,
	kaleidoscopeEffectDefinition,
	chromaKeyEffectDefinition,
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
