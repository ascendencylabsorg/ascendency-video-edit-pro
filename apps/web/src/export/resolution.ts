export const EXPORT_RESOLUTION_VALUES = [
	"project",
	"360p",
	"480p",
	"720p",
	"1080p",
	"2k",
	"4k",
] as const;

export type ExportResolution = (typeof EXPORT_RESOLUTION_VALUES)[number];

export const EXPORT_RESOLUTION_SHORT_SIDE: Record<
	Exclude<ExportResolution, "project">,
	number
> = {
	"360p": 360,
	"480p": 480,
	"720p": 720,
	"1080p": 1080,
	"2k": 1440,
	"4k": 2160,
};

export const EXPORT_RESOLUTION_LABELS: Record<ExportResolution, string> = {
	project: "Project size",
	"360p": "360p - Smallest file size",
	"480p": "480p",
	"720p": "720p",
	"1080p": "1080p - Recommended",
	"2k": "2K",
	"4k": "4K - Largest file size",
};

export function isExportResolution(value: string): value is ExportResolution {
	return EXPORT_RESOLUTION_VALUES.some(
		(resolutionValue) => resolutionValue === value,
	);
}

const evenRound = ({ value }: { value: number }): number =>
	Math.max(2, 2 * Math.round(value / 2));

export function exportSizeFor({
	canvasSize,
	resolution,
}: {
	canvasSize: { width: number; height: number };
	resolution: ExportResolution;
}): { width: number; height: number } {
	if (resolution === "project") {
		return canvasSize;
	}

	const shortSide = EXPORT_RESOLUTION_SHORT_SIDE[resolution];
	const scale = shortSide / Math.min(canvasSize.width, canvasSize.height);

	return {
		width: evenRound({ value: canvasSize.width * scale }),
		height: evenRound({ value: canvasSize.height * scale }),
	};
}
