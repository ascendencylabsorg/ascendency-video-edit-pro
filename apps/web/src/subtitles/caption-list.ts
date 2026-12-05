import type { TextClipRef } from "./find-replace";

export const TICKS_PER_SECOND = 120_000;

const TICKS_PER_TENTH = TICKS_PER_SECOND / 10;
const TENTHS_PER_MINUTE = 600;
const TENTHS_PER_HOUR = 36_000;

export interface CaptionListRow {
	trackId: string;
	elementId: string;
	startTime: number;
	timeLabel: string;
	content: string;
}

export interface CaptionContentPatch {
	trackId: string;
	elementId: string;
	content: string;
}

function pad({ value, length }: { value: number; length: number }): string {
	return String(value).padStart(length, "0");
}

export function formatListTime({ ticks }: { ticks: number }): string {
	if (!Number.isFinite(ticks) || ticks < 0) {
		return "00:00.0";
	}

	const totalTenths = Math.floor(ticks / TICKS_PER_TENTH);
	const tenths = totalTenths % 10;

	if (totalTenths >= TENTHS_PER_HOUR) {
		const hours = Math.floor(totalTenths / TENTHS_PER_HOUR);
		const minutes = Math.floor(
			(totalTenths % TENTHS_PER_HOUR) / TENTHS_PER_MINUTE,
		);
		const seconds = Math.floor((totalTenths % TENTHS_PER_MINUTE) / 10);
		return `${hours}:${pad({ value: minutes, length: 2 })}:${pad({ value: seconds, length: 2 })}.${tenths}`;
	}

	const minutes = Math.floor(totalTenths / TENTHS_PER_MINUTE);
	const seconds = Math.floor((totalTenths % TENTHS_PER_MINUTE) / 10);
	return `${pad({ value: minutes, length: 2 })}:${pad({ value: seconds, length: 2 })}.${tenths}`;
}

function compareText({ left, right }: { left: string; right: string }): number {
	if (left === right) {
		return 0;
	}
	return left < right ? -1 : 1;
}

export function captionListRows({
	clips,
}: {
	clips: TextClipRef[];
}): CaptionListRow[] {
	return [...clips]
		.sort(
			(a, b) =>
				a.startTime - b.startTime ||
				compareText({ left: a.trackId, right: b.trackId }) ||
				compareText({ left: a.elementId, right: b.elementId }),
		)
		.map((clip) => ({
			trackId: clip.trackId,
			elementId: clip.elementId,
			startTime: clip.startTime,
			timeLabel: formatListTime({ ticks: clip.startTime }),
			content: clip.content,
		}));
}

export function contentPatchIfChanged({
	row,
	nextContent,
}: {
	row: CaptionListRow;
	nextContent: string;
}): CaptionContentPatch | null {
	if (nextContent === row.content) {
		return null;
	}

	return {
		trackId: row.trackId,
		elementId: row.elementId,
		content: nextContent,
	};
}
