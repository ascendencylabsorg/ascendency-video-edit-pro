import { describe, expect, test } from "bun:test";
import { buildContentUpdates, clampCurrent } from "../find-replace-state";

const tracks: Array<{
	id: string;
	elements: Array<{
		id: string;
		params?: Record<string, number | string | boolean>;
	}>;
}> = [
	{
		id: "track-a",
		elements: [
			{
				id: "a1",
				params: { content: "take nad daily", fontSize: 48, color: "#fff" },
			},
			{
				id: "a2",
				params: { content: "NAD boosts", fontSize: 32 },
			},
		],
	},
	{
		id: "track-b",
		elements: [{ id: "b1", params: { content: "Nadia" } }],
	},
];

describe("clampCurrent", () => {
	test("clamps above the last index", () => {
		expect(clampCurrent({ current: 5, total: 3 })).toBe(2);
	});

	test("clamps below zero", () => {
		expect(clampCurrent({ current: -1, total: 3 })).toBe(0);
	});

	test("returns zero when there are no matches", () => {
		expect(clampCurrent({ current: 4, total: 0 })).toBe(0);
	});
});

describe("buildContentUpdates", () => {
	test("keeps the other params and replaces the content", () => {
		const updates = buildContentUpdates({
			tracks,
			patches: [
				{ trackId: "track-a", elementId: "a1", content: "take nad weekly" },
			],
		});

		expect(updates).toEqual([
			{
				trackId: "track-a",
				elementId: "a1",
				patch: {
					params: {
						content: "take nad weekly",
						fontSize: 48,
						color: "#fff",
					},
				},
			},
		]);
	});

	test("skips patches whose element is missing", () => {
		const updates = buildContentUpdates({
			tracks,
			patches: [
				{ trackId: "track-a", elementId: "missing", content: "nope" },
				{ trackId: "missing-track", elementId: "a1", content: "nope" },
			],
		});

		expect(updates).toEqual([]);
	});

	test("returns two updates in order for two patches", () => {
		const updates = buildContentUpdates({
			tracks,
			patches: [
				{ trackId: "track-a", elementId: "a2", content: "first" },
				{ trackId: "track-b", elementId: "b1", content: "second" },
			],
		});

		expect(updates.map((update) => update.elementId)).toEqual(["a2", "b1"]);
		expect(updates.map((update) => update.patch.params.content)).toEqual([
			"first",
			"second",
		]);
	});
});
