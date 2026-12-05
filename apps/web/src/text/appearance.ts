import type { ParamDefinition, ParamValues } from "@/params";

export const textAppearanceParams: ParamDefinition[] = [
	{ key: "runs", label: "Colour Runs (JSON)", type: "text", default: "", keyframable: false },
	{ key: "wrapWidth", label: "Wrap Width (em, 0 = off)", type: "number", default: 0, min: 0, max: 100, step: 0.1, keyframable: false },
	{ key: "stroke.enabled", label: "Outline Enabled", type: "boolean", default: false, keyframable: false },
	{ key: "stroke.color", label: "Outline Color", type: "color", default: "#101010", keyframable: false },
	{ key: "stroke.width", label: "Outline Width (em)", type: "number", default: 0.11, min: 0, max: 0.5, step: 0.01, keyframable: false },
	{ key: "shadow.enabled", label: "Shadow Enabled", type: "boolean", default: false, keyframable: false },
	{ key: "shadow.color", label: "Shadow Color", type: "color", default: "#00000099", keyframable: false },
	{ key: "shadow.blur", label: "Shadow Blur (em)", type: "number", default: 0.12, min: 0, max: 1, step: 0.01, keyframable: false },
	{ key: "shadow.offsetX", label: "Shadow X (em)", type: "number", default: 0, min: -1, max: 1, step: 0.01, keyframable: false },
	{ key: "shadow.offsetY", label: "Shadow Y (em)", type: "number", default: 0.04, min: -1, max: 1, step: 0.01, keyframable: false },
	{ key: "glow.enabled", label: "Glow Enabled", type: "boolean", default: false, keyframable: false },
	{ key: "glow.color", label: "Glow Color", type: "color", default: "#FFFFFFCC", keyframable: false },
	{ key: "glow.size", label: "Glow Size (em)", type: "number", default: 0.3, min: 0, max: 1, step: 0.01, keyframable: false },
	{ key: "curve", label: "Curve", type: "number", default: 0, min: -100, max: 100, step: 1, keyframable: false },
	{ key: "reveal", label: "Reveal %", type: "number", default: 100, min: 0, max: 100, step: 1, keyframable: true },
];

export interface TextAppearance {
	stroke: { enabled: boolean; color: string; width: number };
	shadow: { enabled: boolean; color: string; blur: number; offsetX: number; offsetY: number };
	glow?: { enabled: boolean; color: string; size: number };
	/** Optional so pre-existing appearance literals keep type-checking; always resolved. */
	curve?: number;
	/** Typewriter reveal percentage, 0..100. Optional for the same reason as `curve`. */
	reveal?: number;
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
	};
}
