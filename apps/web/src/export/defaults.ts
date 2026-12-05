import type { ExportOptions } from "./index";

export const DEFAULT_EXPORT_OPTIONS = {
	format: "mp4",
	quality: "high",
	includeAudio: true,
	reduceHiss: false,
	evenOutVolume: false,
} satisfies ExportOptions;
