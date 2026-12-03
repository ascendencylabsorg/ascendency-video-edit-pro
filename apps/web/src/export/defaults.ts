import type { ExportOptions } from "./index";

export const DEFAULT_EXPORT_OPTIONS = {
	format: "mp4",
	// Delivery grade by default: a finished reel should not be softened by its own export.
	quality: "very_high",
	includeAudio: true,
} satisfies ExportOptions;
