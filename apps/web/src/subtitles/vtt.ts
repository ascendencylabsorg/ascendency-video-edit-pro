import type { ParseSubtitleResult, SubtitleCue } from "./types";

const TIMESTAMP_PATTERN = /^(?:(\d{2}):)?(\d{2}):(\d{2})[.](\d{1,3})$/;
const NON_CUE_BLOCK_PATTERN = /^(?:NOTE|STYLE|REGION)(?:\s|$)/;
const TAG_PATTERN = /<\/?(?:c|i|b|u|v|lang|ruby|rt)(?:[.\s][^>]*)?>/gi;
const INLINE_TIMESTAMP_PATTERN = /<(?:(\d{2}):)?(\d{2}):(\d{2})[.](\d{1,3})>/g;
const ENTITY_PATTERN = /&(?:amp|lt|gt|nbsp|lrm|rlm);/g;

const VTT_ENTITIES: Record<string, string> = {
	"&amp;": "&",
	"&lt;": "<",
	"&gt;": ">",
	"&nbsp;": "\u00a0",
	"&lrm;": "\u200e",
	"&rlm;": "\u200f",
};

export function parseVtt({ input }: { input: string }): ParseSubtitleResult {
	const normalized = input
		.replace(/^\uFEFF/, "")
		.replace(/\r\n?/g, "\n")
		.trim();
	if (!normalized) {
		return {
			captions: [],
			skippedCueCount: 0,
			warnings: [],
		};
	}

	const firstLine = normalized
		.split("\n")
		.find((line) => line.trim().length > 0);
	if (!firstLine || !firstLine.trim().startsWith("WEBVTT")) {
		return {
			captions: [],
			skippedCueCount: 0,
			warnings: ["This is not a WebVTT file."],
		};
	}

	const blocks = normalized.split(/\n{2,}/);
	const cues: SubtitleCue[] = [];
	let skippedCueCount = 0;

	for (const block of blocks) {
		const lines = block
			.split("\n")
			.map((line) => line.trim())
			.filter((line) => line.length > 0);

		if (lines.length === 0 || lines[0]?.startsWith("WEBVTT")) {
			continue;
		}

		if (NON_CUE_BLOCK_PATTERN.test(lines[0] ?? "")) {
			continue;
		}

		if (lines.length < 2) {
			skippedCueCount += 1;
			continue;
		}

		const timingIndex = parseVttTiming({ line: lines[0] ?? "" }) ? 0 : 1;
		const timingLine = lines[timingIndex];
		const timing = timingLine ? parseVttTiming({ line: timingLine }) : null;
		if (!timing) {
			skippedCueCount += 1;
			continue;
		}

		const text = lines
			.slice(timingIndex + 1)
			.map((line) => stripVttText({ input: line }))
			.join("\n")
			.trim();
		if (!text) {
			skippedCueCount += 1;
			continue;
		}

		if (timing.duration <= 0) {
			skippedCueCount += 1;
			continue;
		}

		cues.push({
			text,
			startTime: timing.startTime,
			duration: timing.duration,
		});
	}

	return {
		captions: cues,
		skippedCueCount,
		warnings: [],
	};
}

function parseVttTiming({
	line,
}: {
	line: string;
}): { startTime: number; endTime: number; duration: number } | null {
	const separatorIndex = line.indexOf("-->");
	if (separatorIndex === -1) {
		return null;
	}

	const rawStart = line.slice(0, separatorIndex).trim();
	// Cue settings follow the end timestamp; only the timestamp itself matters.
	const rawEnd = line
		.slice(separatorIndex + 3)
		.trim()
		.split(/\s+/)[0];
	if (!rawStart || !rawEnd) {
		return null;
	}

	const startTime = parseVttTimestamp({ input: rawStart });
	const endTime = parseVttTimestamp({ input: rawEnd });
	if (!Number.isFinite(startTime) || !Number.isFinite(endTime)) {
		return null;
	}

	return {
		startTime,
		endTime,
		duration: endTime - startTime,
	};
}

function parseVttTimestamp({ input }: { input: string }): number {
	const match = input.trim().match(TIMESTAMP_PATTERN);
	if (!match) {
		return Number.NaN;
	}

	const [, hours, minutes, seconds, milliseconds] = match;
	const parsedHours = hours ? Number.parseInt(hours, 10) : 0;
	const parsedMinutes = Number.parseInt(minutes ?? "", 10);
	const parsedSeconds = Number.parseInt(seconds ?? "", 10);
	const parsedMilliseconds = Number.parseInt(
		(milliseconds ?? "").padEnd(3, "0"),
		10,
	);

	return (
		parsedHours * 3600 +
		parsedMinutes * 60 +
		parsedSeconds +
		parsedMilliseconds / 1000
	);
}

function stripVttText({ input }: { input: string }): string {
	return input
		.replace(INLINE_TIMESTAMP_PATTERN, "")
		.replace(TAG_PATTERN, "")
		.replace(
			ENTITY_PATTERN,
			(entity) => VTT_ENTITIES[entity.toLowerCase()] ?? entity,
		);
}
