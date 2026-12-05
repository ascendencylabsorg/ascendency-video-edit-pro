import type { ParseSubtitleResult, SubtitleCue } from "./types";

export const LRC_LAST_CUE_SECONDS = 3;

const TIME_TAG_PATTERN = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const METADATA_TAG_PATTERN = /^\[([a-zA-Z]+):([^\]]*)\]$/;
const OFFSET_TAG_PATTERN = /^\[offset:\s*([+-]?\d+)\s*\]$/i;
const ENHANCED_WORD_TAG_PATTERN = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g;

interface RawEntry {
	time: number;
	text: string;
	order: number;
}

export function parseLrc({ input }: { input: string }): ParseSubtitleResult {
	const normalized = input.replace(/\r\n?/g, "\n");
	const lines = normalized.split("\n").map((line) => line.trim());

	const entries: RawEntry[] = [];
	let skippedCueCount = 0;
	let offsetSeconds = 0;

	for (const line of lines) {
		if (!line) {
			continue;
		}

		const offsetMatch = line.match(OFFSET_TAG_PATTERN);
		const offsetValue = offsetMatch?.[1];
		if (offsetValue) {
			offsetSeconds = Number.parseInt(offsetValue, 10) / 1000;
			continue;
		}

		if (METADATA_TAG_PATTERN.test(line)) {
			continue;
		}

		const { times, rest } = collectLeadingTimeTags({ line });
		if (times.length === 0) {
			skippedCueCount += 1;
			continue;
		}

		const text = normalizeText({ input: rest });
		for (const time of times) {
			entries.push({
				time: Math.max(0, time - offsetSeconds),
				text,
				order: entries.length,
			});
		}
	}

	const sorted = [...entries].sort((a, b) =>
		a.time === b.time ? a.order - b.order : a.time - b.time,
	);

	const captions: SubtitleCue[] = [];
	for (let index = 0; index < sorted.length; index += 1) {
		const entry = sorted[index];
		if (!entry) {
			continue;
		}

		const nextTime = sorted[index + 1]?.time;
		const duration =
			nextTime === undefined ? LRC_LAST_CUE_SECONDS : nextTime - entry.time;

		if (duration <= 0) {
			skippedCueCount += 1;
			continue;
		}

		// An entry with no text only terminates the cue before it.
		if (!entry.text) {
			continue;
		}

		captions.push({
			text: entry.text,
			startTime: entry.time,
			duration,
		});
	}

	return {
		captions,
		skippedCueCount,
		warnings: [],
	};
}

function collectLeadingTimeTags({
	line,
}: {
	line: string;
}): { times: number[]; rest: string } {
	const times: number[] = [];
	let cursor = 0;

	TIME_TAG_PATTERN.lastIndex = 0;
	let match = TIME_TAG_PATTERN.exec(line);
	while (match && match.index === cursor) {
		const [, minutes, seconds, fraction] = match;
		const parsedMinutes = Number.parseInt(minutes ?? "", 10);
		const parsedSeconds = Number.parseInt(seconds ?? "", 10);
		const parsedFraction = fraction ? Number(`0.${fraction}`) : 0;
		times.push(parsedMinutes * 60 + parsedSeconds + parsedFraction);

		cursor = TIME_TAG_PATTERN.lastIndex;
		match = TIME_TAG_PATTERN.exec(line);
	}
	TIME_TAG_PATTERN.lastIndex = 0;

	return { times, rest: line.slice(cursor) };
}

function normalizeText({ input }: { input: string }): string {
	return input
		.replace(ENHANCED_WORD_TAG_PATTERN, "")
		.replace(/\s+/g, " ")
		.trim();
}
