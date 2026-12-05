import type { ExportFormat } from "./index";

export function videoCodecFor({
	format,
}: {
	format: ExportFormat;
}): "avc" | "vp9" {
	return format === "webm" ? "vp9" : "avc";
}

export function preferredAudioCodecFor({
	format,
}: {
	format: ExportFormat;
}): "aac" | "opus" {
	return format === "webm" ? "opus" : "aac";
}

export function canFallBackToOpus({
	format,
}: {
	format: ExportFormat;
}): boolean {
	return format !== "mov";
}
