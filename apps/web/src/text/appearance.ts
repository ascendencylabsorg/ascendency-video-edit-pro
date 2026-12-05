import type { ParamDefinition, ParamValues } from "@/params";
import type { ElementAnimations } from "@/animation/types";
import { resolveAnimationPathValueAtTime } from "@/animation/resolve";
import { LETTER_FX, readLetterFx, type LetterFx } from "./letter-fx";

const LETTER_FX_LABELS: Record<LetterFx, string> = {
	none: "None",
	fade: "Fade",
	rise: "Rise",
	drop: "Drop",
	pop: "Pop",
	wave: "Wave",
};

export const textAppearanceParams: ParamDefinition[] = [
	{ key: "runs", label: "Colour Runs (JSON)", type: "text", default: "", keyframable: false },
	{ key: "wrapWidth", label: "Wrap Width (em, 0 = off)", type: "number", default: 0, min: 0, max: 100, step: 0.1, keyframable: false },
	{ key: "stroke.enabled", label: "Outline Enabled", type: "boolean", default: false, keyframable: false },
	{ key: "stroke.color", label: "Outline Color", type: "color", default: "#101010", keyframable: false },
	{ key: "stroke.width", label: "Outline Width (em)", type: "number", default: 0.11, min: 0, max: 0.5, step: 0.01, keyframable: true },
	{ key: "shadow.enabled", label: "Shadow Enabled", type: "boolean", default: false, keyframable: false },
	{ key: "shadow.color", label: "Shadow Color", type: "color", default: "#00000099", keyframable: false },
	{ key: "shadow.blur", label: "Shadow Blur (em)", type: "number", default: 0.12, min: 0, max: 1, step: 0.01, keyframable: true },
	{ key: "shadow.offsetX", label: "Shadow X (em)", type: "number", default: 0, min: -1, max: 1, step: 0.01, keyframable: true },
	{ key: "shadow.offsetY", label: "Shadow Y (em)", type: "number", default: 0.04, min: -1, max: 1, step: 0.01, keyframable: true },
	{ key: "glow.enabled", label: "Glow Enabled", type: "boolean", default: false, keyframable: false },
	{ key: "glow.color", label: "Glow Color", type: "color", default: "#FFFFFFCC", keyframable: false },
	{ key: "glow.size", label: "Glow Size (em)", type: "number", default: 0.3, min: 0, max: 1, step: 0.01, keyframable: true },
	{ key: "curve", label: "Curve", type: "number", default: 0, min: -100, max: 100, step: 1, keyframable: true },
	{ key: "reveal", label: "Reveal %", type: "number", default: 100, min: 0, max: 100, step: 1, keyframable: true },
	{
		key: "letterFx",
		label: "Letter animation",
		type: "select",
		default: "none",
		keyframable: false,
		options: LETTER_FX.map((value) => ({ value, label: LETTER_FX_LABELS[value] })),
	},
	{ key: "letterProgress", label: "Letter animation %", type: "number", default: 100, min: 0, max: 100, step: 1, keyframable: true },
];

export interface TextAppearance {
	stroke: { enabled: boolean; color: string; width: number };
	shadow: { enabled: boolean; color: string; blur: number; offsetX: number; offsetY: number };
	glow?: { enabled: boolean; color: string; size: number };
	/** Optional so pre-existing appearance literals keep type-checking; always resolved. */
	curve?: number;
	/** Typewriter reveal percentage, 0..100. Optional for the same reason as `curve`. */
	reveal?: number;
	/** Per-letter animation preset. Optional for the same reason as `curve`. */
	letterFx?: LetterFx;
	/** Letter animation progress, 0..100. Optional for the same reason as `curve`. */
	letterProgress?: number;
}

export function readTextAppearance({ params }: { params: ParamValues }): TextAppearance {
	const number = ({ key, fallback, min, max }: { key: string; fallback: number; min: number; max: number }) => {
		const value = params[key];
		return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
	};
	const color = ({ key, fallback }: { key: string; fallback: string }) => {
		const value = params[key];
		return typeof value === "string" && /^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/.test(value) ? value : fallback;
	};
	return {
		stroke: {
			enabled: params["stroke.enabled"] === true,
			color: color({ key: "stroke.color", fallback: "#101010" }),
			width: number({ key: "stroke.width", fallback: 0.11, min: 0, max: 0.5 }),
		},
		shadow: {
			enabled: params["shadow.enabled"] === true,
			color: color({ key: "shadow.color", fallback: "#00000099" }),
			blur: number({ key: "shadow.blur", fallback: 0.12, min: 0, max: 1 }),
			offsetX: number({ key: "shadow.offsetX", fallback: 0, min: -1, max: 1 }),
			offsetY: number({ key: "shadow.offsetY", fallback: 0.04, min: -1, max: 1 }),
		},
		glow: {
			enabled: params["glow.enabled"] === true,
			color: color({ key: "glow.color", fallback: "#FFFFFFCC" }),
			size: number({ key: "glow.size", fallback: 0.3, min: 0, max: 1 }),
		},
		curve: number({ key: "curve", fallback: 0, min: -100, max: 100 }),
		reveal: number({ key: "reveal", fallback: 100, min: 0, max: 100 }),
		letterFx: readLetterFx({ value: params.letterFx }),
		letterProgress: number({ key: "letterProgress", fallback: 100, min: 0, max: 100 }),
	};
}

/**
 * The appearance a text clip paints with at `localTime`: the same values
 * `readTextAppearance` returns, with the keyframable numbers resolved through
 * the element's animation channels. Without keyframes each value is the
 * static one.
 */
export function resolveTextAppearanceAtTime({
	params,
	animations,
	localTime,
}: {
	params: ParamValues;
	animations: ElementAnimations | undefined;
	localTime: number;
}): TextAppearance {
	const appearance = readTextAppearance({ params });
	const resolve = ({ key, value }: { key: string; value: number }) =>
		resolveAnimationPathValueAtTime({
			animations,
			propertyPath: key,
			localTime: Math.max(0, localTime),
			fallbackValue: value,
		});
	return {
		...appearance,
		stroke: {
			...appearance.stroke,
			width: resolve({ key: "stroke.width", value: appearance.stroke.width }),
		},
		shadow: {
			...appearance.shadow,
			blur: resolve({ key: "shadow.blur", value: appearance.shadow.blur }),
			offsetX: resolve({
				key: "shadow.offsetX",
				value: appearance.shadow.offsetX,
			}),
			offsetY: resolve({
				key: "shadow.offsetY",
				value: appearance.shadow.offsetY,
			}),
		},
		glow: appearance.glow
			? {
					...appearance.glow,
					size: resolve({ key: "glow.size", value: appearance.glow.size }),
				}
			: undefined,
		curve: resolve({ key: "curve", value: appearance.curve ?? 0 }),
		letterProgress: resolve({
			key: "letterProgress",
			value: appearance.letterProgress ?? 100,
		}),
	};
}
