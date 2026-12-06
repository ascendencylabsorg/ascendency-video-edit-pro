import { describe, expect, test } from "bun:test";
import { mergeBookmarks } from "../merge";

describe("mergeBookmarks", () => {
	test("a nearby incoming comment replaces the note and keeps the time", () => {
		const merged = mergeBookmarks({
			existing: [{ time: 120_000, note: "a" }],
			incoming: [
				{ time: 120_500, note: "b" },
				{ time: 600_000, note: "c" },
			],
		});

		expect(merged).toEqual([
			{ time: 120_000, note: "b" },
			{ time: 600_000, note: "c" },
		]);
	});

	test("keeps the existing colour when the reply has none", () => {
		const merged = mergeBookmarks({
			existing: [{ time: 120_000, note: "a", color: "#ff0000" }],
			incoming: [{ time: 120_400, note: "b" }],
		});

		expect(merged).toEqual([{ time: 120_000, note: "b", color: "#ff0000" }]);
	});

	test("adds a comment further than 1200 ticks away and sorts the list", () => {
		const merged = mergeBookmarks({
			existing: [{ time: 600_000, note: "later" }],
			incoming: [{ time: 1_200_000, note: "first" }],
		});

		expect(merged).toEqual([
			{ time: 600_000, note: "later" },
			{ time: 1_200_000, note: "first" },
		]);
	});

	test("leaves the existing list untouched", () => {
		const existing = [{ time: 120_000, note: "a" }];

		const merged = mergeBookmarks({
			existing,
			incoming: [{ time: 120_500, note: "b" }],
		});

		expect(merged).not.toBe(existing);
		expect(merged).toEqual([{ time: 120_000, note: "b" }]);
		expect(existing).toEqual([{ time: 120_000, note: "a" }]);
	});
});
