import type { MediaTime } from "@/wasm";

export type TransitionPresetId = string;

export interface Transition {
	id: string;
	presetId: TransitionPresetId;
	duration: MediaTime;
	isOverlap: boolean;
	params?: Record<
		string,
		number | [number, number] | [number, number, number, number]
	>;
}

export interface TransitionPreset {
	id: TransitionPresetId;
	name: string;
	category: string;
	defaultDuration: MediaTime;
	isOverlap: boolean;
	params: {
		name: string;
		kind: "float" | "vec2" | "vec4";
		default: number | number[];
		min?: number;
		max?: number;
	}[];
}

export type TransitionRefusal = "not-adjacent" | "too-short";

export const TRANSITION_MESSAGES: Record<TransitionRefusal, string> = {
	"not-adjacent": "Transition can only be added between two clips.",
	"too-short": "Can't add transition. The clip is too short.",
};
