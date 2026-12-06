import type { RetimeConfig, SpeedCurve } from "@/timeline";
import {
	SPEED_CURVE_PRESETS,
	SPEED_CURVE_PRESET_LABELS,
	buildConstantRetime,
	buildCurveRetime,
	getSourceTimeAtClipTime,
	type SpeedCurvePresetId,
} from "@/retime";

export const NO_CURVE = "none";
export const CUSTOM_CURVE = "custom";

const CURVE_POINT_TOLERANCE = 1e-9;

function isPresetId(choice: string): choice is SpeedCurvePresetId {
	return choice in SPEED_CURVE_PRESETS;
}

const PRESET_IDS: SpeedCurvePresetId[] = Object.keys(
	SPEED_CURVE_PRESETS,
).filter((preset): preset is SpeedCurvePresetId => isPresetId(preset));

export const SPEED_CURVE_OPTIONS: { value: string; label: string }[] = [
	{ value: NO_CURVE, label: "None" },
	...PRESET_IDS.map((preset) => ({
		value: preset,
		label: SPEED_CURVE_PRESET_LABELS[preset],
	})),
	{ value: CUSTOM_CURVE, label: "Custom" },
];

function pointsMatch({
	points,
	presetPoints,
}: {
	points: number[];
	presetPoints: readonly number[];
}): boolean {
	if (points.length !== presetPoints.length) return false;

	return points.every((point, index) => {
		const presetPoint = presetPoints[index];
		return (
			presetPoint !== undefined &&
			Math.abs(point - presetPoint) <= CURVE_POINT_TOLERANCE
		);
	});
}

function findPresetId({
	curve,
}: {
	curve: SpeedCurve;
}): SpeedCurvePresetId | null {
	for (const preset of PRESET_IDS) {
		const presetPoints = SPEED_CURVE_PRESETS[preset];
		if (pointsMatch({ points: curve.points, presetPoints })) return preset;
	}

	return null;
}

export function curveChoiceOf({ retime }: { retime?: RetimeConfig }): string {
	const curve = retime?.curve;
	if (!curve) return NO_CURVE;

	return findPresetId({ curve }) ?? CUSTOM_CURVE;
}

export function retimeForChoice({
	choice,
	element,
}: {
	choice: string;
	element: { duration: number; retime?: RetimeConfig };
}): RetimeConfig | undefined {
	const maintainPitch = element.retime?.maintainPitch ?? false;

	if (choice === NO_CURVE) {
		if (!maintainPitch) return undefined;
		return buildConstantRetime({ rate: 1, maintainPitch });
	}

	if (isPresetId(choice)) {
		const sourceSpan = getSourceTimeAtClipTime({
			clipTime: element.duration,
			retime: element.retime,
		});
		return buildCurveRetime({ preset: choice, sourceSpan, maintainPitch });
	}

	if (choice === CUSTOM_CURVE) {
		if (element.retime?.curve) return element.retime;

		const sourceSpan = getSourceTimeAtClipTime({
			clipTime: element.duration,
			retime: element.retime,
		});
		return {
			rate: 1,
			maintainPitch,
			curve: { points: [1, 1, 1, 1, 1], sourceSpan },
		};
	}

	return element.retime;
}
