export const LOUDNESS_TARGETS = [
	{ id: "social", label: "Social", lufs: -14 },
	{ id: "podcast", label: "Podcast", lufs: -16 },
	{ id: "broadcast", label: "Broadcast", lufs: -23 },
] as const;

export type LoudnessTargetId = (typeof LOUDNESS_TARGETS)[number]["id"];

export function formatLufs({ lufs }: { lufs: number }): string {
	return Number.isFinite(lufs) ? `${lufs.toFixed(1)} LUFS` : "Silent";
}

export function describeChange({
	measuredLufs,
	volumeDb,
	clamped,
}: {
	measuredLufs: number;
	volumeDb: number;
	clamped: boolean;
}): string {
	const sign = volumeDb > 0 ? "+" : "";
	const limit = clamped ? " (limit reached)" : "";
	return `Measured ${formatLufs({ lufs: measuredLufs })}. Volume set to ${sign}${volumeDb.toFixed(1)} dB${limit}.`;
}
