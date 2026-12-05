import { describe, expect, test } from "bun:test";
import { planCaptionSplit } from "../split";

const ROW = { start: 0, duration: 360_000, text: "hello big world" };

describe("planCaptionSplit", () => {
	test("splits at the nearest space to the playhead fraction", () => {
		expect(planCaptionSplit({ row: ROW, splitTicks: 120_000 })).toEqual({
			first: { start: 0, duration: 120_000, text: "hello" },
			second: { start: 120_000, duration: 240_000, text: "big world" },
		});
	});

	test("moves the character index to the nearest space", () => {
		expect(planCaptionSplit({ row: ROW, splitTicks: 300_000 })).toEqual({
			first: { start: 0, duration: 300_000, text: "hello big" },
			second: { start: 300_000, duration: 60_000, text: "world" },
		});
	});

	test("refuses a split too close to the start", () => {
		expect(planCaptionSplit({ row: ROW, splitTicks: 12_000 })).toBeNull();
	});

	test("refuses a split too close to the end", () => {
		expect(planCaptionSplit({ row: ROW, splitTicks: 350_000 })).toBeNull();
	});

	test("refuses text with no space", () => {
		expect(
			planCaptionSplit({
				row: { start: 0, duration: 360_000, text: "hello" },
				splitTicks: 120_000,
			}),
		).toBeNull();
	});

	test("respects a row that does not start at zero", () => {
		expect(
			planCaptionSplit({
				row: { start: 240_000, duration: 240_000, text: "one two" },
				splitTicks: 360_000,
			}),
		).toEqual({
			first: { start: 240_000, duration: 120_000, text: "one" },
			second: { start: 360_000, duration: 120_000, text: "two" },
		});
	});
});
