import { describe, expect, test } from "bun:test";
import { shotListFileName, shotListText, shotRows } from "../shot-list";

describe("shotRows", () => {
	test("splits the clip at a cut into two labelled rows", () => {
		const rows = shotRows({
			cutTicks: [600_000],
			clipStart: 0,
			clipEnd: 1_200_000,
		});

		expect(rows).toEqual([
			{ index: 1, start: 0, end: 600_000, label: "Shot 1 · 0:00.0–0:05.0" },
			{
				index: 2,
				start: 600_000,
				end: 1_200_000,
				label: "Shot 2 · 0:05.0–0:10.0",
			},
		]);
	});

	test("drops cuts outside the clip and duplicates, and sorts the rest", () => {
		const rows = shotRows({
			cutTicks: [1_000_000, 400_000, 400_000, -1, 2_000_000, 0],
			clipStart: 120_000,
			clipEnd: 1_200_000,
		});

		expect(rows.map((row) => [row.start, row.end])).toEqual([
			[120_000, 400_000],
			[400_000, 1_000_000],
			[1_000_000, 1_200_000],
		]);
		expect(rows.map((row) => row.index)).toEqual([1, 2, 3]);
	});

	test("a clip starting late still yields one row to its end", () => {
		const rows = shotRows({
			cutTicks: [],
			clipStart: 120_000,
			clipEnd: 1_200_000,
		});

		expect(rows).toEqual([
			{
				index: 1,
				start: 120_000,
				end: 1_200_000,
				label: "Shot 1 · 0:01.0–0:10.0",
			},
		]);
	});

	test("formats 7_848_000 ticks as 1:05.4", () => {
		const rows = shotRows({ cutTicks: [], clipStart: 0, clipEnd: 7_848_000 });

		expect(rows[0].label).toBe("Shot 1 · 0:00.0–1:05.4");
	});

	test("has no shots when the clip is empty or inverted", () => {
		expect(shotRows({ cutTicks: [600_000], clipStart: 0, clipEnd: 0 })).toEqual(
			[],
		);
		expect(
			shotRows({ cutTicks: [], clipStart: 1_200_000, clipEnd: 0 }),
		).toEqual([]);
	});
});

describe("shotListText", () => {
	test("joins the two shot labels with newlines", () => {
		const rows = shotRows({
			cutTicks: [600_000],
			clipStart: 0,
			clipEnd: 1_200_000,
		});

		expect(shotListText({ rows })).toBe(
			"Shot 1 · 0:00.0–0:05.0\nShot 2 · 0:05.0–0:10.0",
		);
	});

	test("is empty when there are no shots", () => {
		expect(shotListText({ rows: [] })).toBe("");
	});
});

describe("shotListFileName", () => {
	test("appends -shots.txt to the project name", () => {
		expect(shotListFileName({ base: "Interview" })).toBe("Interview-shots.txt");
	});

	test("falls back to shots.txt when there is no base", () => {
		expect(shotListFileName({ base: "" })).toBe("shots.txt");
	});
});
