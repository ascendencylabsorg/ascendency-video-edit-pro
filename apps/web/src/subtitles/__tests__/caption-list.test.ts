import { describe, expect, test } from "bun:test";
import {
	captionListRows,
	contentPatchIfChanged,
	formatListTime,
	type CaptionListRow,
} from "../caption-list";
import type { TextClipRef } from "../find-replace";

const clip = ({
	trackId,
	elementId,
	startTime,
	content,
}: {
	trackId: string;
	elementId: string;
	startTime: number;
	content: string;
}): TextClipRef => ({ trackId, elementId, startTime, content });

const row = ({
	trackId,
	elementId,
	startTime,
	content,
}: {
	trackId: string;
	elementId: string;
	startTime: number;
	content: string;
}): CaptionListRow => ({
	trackId,
	elementId,
	startTime,
	content,
	timeLabel: formatListTime({ ticks: startTime }),
});

describe("formatListTime", () => {
	test("formats zero", () => {
		expect(formatListTime({ ticks: 0 })).toBe("00:00.0");
	});

	test("formats sub-minute times with floored tenths", () => {
		expect(formatListTime({ ticks: 420_000 })).toBe("00:03.5");
	});

	test("formats minute-scale times", () => {
		expect(formatListTime({ ticks: 7_380_000 })).toBe("01:01.5");
	});

	test("formats times at or over an hour", () => {
		expect(formatListTime({ ticks: 432_000_000 })).toBe("1:00:00.0");
	});

	test("formats negative ticks as zero", () => {
		expect(formatListTime({ ticks: -5 })).toBe("00:00.0");
	});

	test("formats non-finite ticks as zero", () => {
		expect(formatListTime({ ticks: Number.NaN })).toBe("00:00.0");
	});
});

describe("captionListRows", () => {
	test("sorts out-of-order clips by start time and keeps content", () => {
		const rows = captionListRows({
			clips: [
				clip({
					trackId: "track-a",
					elementId: "a2",
					startTime: 240_000,
					content: "second",
				}),
				clip({
					trackId: "track-a",
					elementId: "a1",
					startTime: 120_000,
					content: "first",
				}),
				clip({
					trackId: "track-b",
					elementId: "b1",
					startTime: 480_000,
					content: "third",
				}),
			],
		});

		expect(rows).toEqual([
			{
				trackId: "track-a",
				elementId: "a1",
				startTime: 120_000,
				timeLabel: "00:01.0",
				content: "first",
			},
			{
				trackId: "track-a",
				elementId: "a2",
				startTime: 240_000,
				timeLabel: "00:02.0",
				content: "second",
			},
			{
				trackId: "track-b",
				elementId: "b1",
				startTime: 480_000,
				timeLabel: "00:04.0",
				content: "third",
			},
		]);
	});

	test("breaks start time ties by track id then element id", () => {
		const rows = captionListRows({
			clips: [
				clip({
					trackId: "track-b",
					elementId: "b1",
					startTime: 120_000,
					content: "b",
				}),
				clip({
					trackId: "track-a",
					elementId: "a2",
					startTime: 120_000,
					content: "a2",
				}),
				clip({
					trackId: "track-a",
					elementId: "a1",
					startTime: 120_000,
					content: "a1",
				}),
			],
		});

		expect(rows.map((row) => row.elementId)).toEqual(["a1", "a2", "b1"]);
	});

	test("returns no rows for no clips", () => {
		expect(captionListRows({ clips: [] })).toEqual([]);
	});
});

describe("contentPatchIfChanged", () => {
	test("returns null when the text is unchanged", () => {
		const entry = row({
			trackId: "track-a",
			elementId: "a1",
			startTime: 120_000,
			content: "hello",
		});

		expect(
			contentPatchIfChanged({ row: entry, nextContent: "hello" }),
		).toBeNull();
	});

	test("returns the patch when the text changes", () => {
		const entry = row({
			trackId: "track-a",
			elementId: "a1",
			startTime: 120_000,
			content: "hello",
		});

		expect(
			contentPatchIfChanged({ row: entry, nextContent: "hello there" }),
		).toEqual({
			trackId: "track-a",
			elementId: "a1",
			content: "hello there",
		});
	});
});
