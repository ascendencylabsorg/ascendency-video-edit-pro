import type { EffectDefinition } from "@/effects/types";
import type { ParamValues } from "@/params";

export const BACKGROUND_EFFECT_TYPE = "background";

export interface BackgroundParameters {
	remove: number;
	blur: number;
	dim: number;
	desaturate: number;
	subjectExposure: number;
	subjectContrast: number;
}

export const DEFAULT_BACKGROUND_PARAMETERS: BackgroundParameters = {
	remove: 0,
	blur: 0,
	dim: 0,
	desaturate: 0,
	subjectExposure: 0,
	subjectContrast: 0,
};

/** Imported projects and animated values use the same finite, bounded render parameters. */
export function resolveBackgroundParameters(params: ParamValues): BackgroundParameters {
	const value = ({ key, min = 0 }: { key: keyof BackgroundParameters; min?: number }): number => {
		const input = params[key];
		return typeof input === "number" && Number.isFinite(input) ? Math.max(min, Math.min(1, input)) : 0;
	};
	return {
		remove: value({ key: "remove" }),
		blur: value({ key: "blur" }),
		dim: value({ key: "dim" }),
		desaturate: value({ key: "desaturate" }),
		subjectExposure: value({ key: "subjectExposure", min: -1 }),
		subjectContrast: value({ key: "subjectContrast", min: -1 }),
	};
}

export const backgroundEffectDefinition: EffectDefinition = {
	type: BACKGROUND_EFFECT_TYPE,
	name: "Background separation",
	keywords: ["background", "portrait", "person", "blur", "dim", "subject"],
	params: [
		{ key: "remove", label: "Remove background", type: "number", default: 0, min: 0, max: 1, step: 0.01 },
		{ key: "blur", label: "Background blur", type: "number", default: 0, min: 0, max: 1, step: 0.01 },
		{ key: "dim", label: "Background dim", type: "number", default: 0, min: 0, max: 1, step: 0.01 },
		{ key: "desaturate", label: "Background desaturation", type: "number", default: 0, min: 0, max: 1, step: 0.01 },
		{ key: "subjectExposure", label: "Subject exposure", type: "number", default: 0, min: -1, max: 1, step: 0.01 },
		{ key: "subjectContrast", label: "Subject contrast", type: "number", default: 0, min: -1, max: 1, step: 0.01 },
	],
	// Person masks are applied to video sources in the shared canvas stage before the WASM compositor.
	renderer: { passes: [] },
};
