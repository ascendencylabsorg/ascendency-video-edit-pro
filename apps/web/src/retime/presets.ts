import type { RetimeConfig } from "@/timeline";
import { clampRetimeRate } from "@/retime/rate";

export function buildConstantRetime({
	rate,
	maintainPitch = false,
}: {
	rate: number;
	maintainPitch?: boolean;
}): RetimeConfig {
	return { rate: clampRetimeRate({ rate }), maintainPitch };
}

export const SPEED_CURVE_PRESETS = {
	"ramp-up": [0.5, 0.75, 1, 1.5, 2],
	"ramp-down": [2, 1.5, 1, 0.75, 0.5],
	montage: [1, 2.5, 1, 2.5, 1, 2.5, 1],
	hero: [1.5, 1.5, 0.3, 1.5, 1.5],
	"bullet-time": [2, 0.25, 0.25, 0.25, 2],
	"jump-cut": [1, 1, 6, 1, 1, 6, 1, 1, 6, 1],
	"flash-in": [4, 2, 1, 1, 1],
	"flash-out": [1, 1, 1, 2, 4],
} as const;

export type SpeedCurvePresetId = keyof typeof SPEED_CURVE_PRESETS;

export const SPEED_CURVE_PRESET_LABELS: Record<SpeedCurvePresetId, string> = {
	"ramp-up": "Ramp up",
	"ramp-down": "Ramp down",
	montage: "Montage",
	hero: "Hero",
	"bullet-time": "Bullet time",
	"jump-cut": "Jump cut",
	"flash-in": "Flash in",
	"flash-out": "Flash out",
};

export function buildCurveRetime({
	preset,
	sourceSpan,
	maintainPitch = false,
}: {
	preset: SpeedCurvePresetId;
	sourceSpan: number;
	maintainPitch?: boolean;
}): RetimeConfig {
	return {
		rate: 1,
		maintainPitch,
		curve: {
			points: [...SPEED_CURVE_PRESETS[preset]],
			sourceSpan,
		},
	};
}
