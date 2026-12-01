import type { TrackType } from "@/timeline";

export const TIMELINE_AUDIO_WAVEFORM_COLOR = "rgba(255, 255, 255, 0.7)";

export const TIMELINE_TRACK_THEME: Record<
	TrackType,
	{
		elementClassName: string;
		waveformColor?: string;
	}
> = {
	video: { elementClassName: "transparent" },
	// Ascendency system materials: steel, terracotta, green and ochre. Each holds white labels at 4.5:1 or better,
	// and every track also carries an icon, so type is never told by colour alone. Cobalt stays reserved for the
	// playhead and the one primary action.
	text: { elementClassName: "bg-[#42423D]" },
	audio: {
		elementClassName: "bg-[#9C4426]",
		waveformColor: TIMELINE_AUDIO_WAVEFORM_COLOR,
	},
	graphic: { elementClassName: "bg-[#1D6A44]" },
	effect: { elementClassName: "bg-[#865600]" },
} as const;

export const SELECTED_TRACK_ROW_CLASS = "bg-accent/50";
export const DEFAULT_TIMELINE_BOOKMARK_COLOR = "#1F2BD8";

export function getTimelineElementClassName({
	type,
}: {
	type: TrackType;
}): string {
	return TIMELINE_TRACK_THEME[type].elementClassName.trim();
}
