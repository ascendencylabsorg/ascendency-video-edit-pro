import type { FrameRate } from "opencut-wasm";

export const EXPORT_FRAME_RATE_VALUES = [
	"project",
	"24",
	"25",
	"30",
	"50",
	"60",
] as const;

export type ExportFrameRateChoice = (typeof EXPORT_FRAME_RATE_VALUES)[number];

export const EXPORT_FRAME_RATE_LABELS: Record<ExportFrameRateChoice, string> = {
	project: "Project frame rate",
	"24": "24 fps - Film",
	"25": "25 fps",
	"30": "30 fps - Recommended",
	"50": "50 fps",
	"60": "60 fps - Smoothest",
};

export function isExportFrameRateChoice(
	value: string,
): value is ExportFrameRateChoice {
	return EXPORT_FRAME_RATE_VALUES.some(
		(frameRateValue) => frameRateValue === value,
	);
}

export function exportFrameRateFor({
	choice,
	projectFps,
}: {
	choice: ExportFrameRateChoice;
	projectFps: FrameRate;
}): FrameRate {
	if (choice === "project") {
		return projectFps;
	}

	return { numerator: Number(choice), denominator: 1 };
}
