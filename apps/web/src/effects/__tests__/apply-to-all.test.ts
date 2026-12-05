import { describe, expect, test } from "bun:test";
import { effectToTrackUpdates } from "@/effects/apply-to-all";
import type { Effect } from "@/effects/types";

const colourAdjust = ({ brightness }: { brightness: number }): Effect => ({
	id: "source-effect",
	type: "colour-adjust",
	params: { brightness },
	enabled: true,
});

describe("effectToTrackUpdates", () => {
	test("copies the effect to every visual clip, keeping existing effect ids", () => {
		const effect = colourAdjust({ brightness: 10 });
		const track = {
			id: "main",
			elements: [
				{
					id: "source",
					type: "video",
					effects: [{ ...effect }],
				},
				{ id: "plain", type: "video" },
				{
					id: "image",
					type: "image",
					effects: [
						{
							id: "keep",
							type: "colour-adjust",
							params: { brightness: -5 },
							enabled: false,
						},
					],
				},
				{ id: "voiceover", type: "audio" },
			],
		};

		const updates = effectToTrackUpdates({
			track,
			sourceElementId: "source",
			effect,
			makeId: () => "new-effect",
		});

		expect(updates).toHaveLength(2);

		const plainUpdate = updates.find((update) => update.elementId === "plain");
		expect(plainUpdate?.trackId).toBe("main");
		expect(plainUpdate?.patch.effects).toEqual([
			{
				id: "new-effect",
				type: "colour-adjust",
				params: { brightness: 10 },
				enabled: true,
			},
		]);

		const imageUpdate = updates.find((update) => update.elementId === "image");
		expect(imageUpdate?.patch.effects).toEqual([
			{
				id: "keep",
				type: "colour-adjust",
				params: { brightness: 10 },
				enabled: true,
			},
		]);
		expect(updates.some((update) => update.elementId === "voiceover")).toBe(
			false,
		);
		expect(updates.some((update) => update.elementId === "source")).toBe(false);
	});

	test("skips clips that already match the effect", () => {
		const effect = colourAdjust({ brightness: 10 });
		const track = {
			id: "main",
			elements: [
				{ id: "source", type: "video", effects: [{ ...effect }] },
				{ id: "same", type: "video", effects: [{ ...effect }] },
			],
		};

		expect(
			effectToTrackUpdates({
				track,
				sourceElementId: "source",
				effect,
				makeId: () => "new-effect",
			}),
		).toEqual([]);
	});

	test("updates only the first matching effect on a clip", () => {
		const effect = colourAdjust({ brightness: 10 });
		const track = {
			id: "main",
			elements: [
				{ id: "source", type: "video", effects: [{ ...effect }] },
				{
					id: "twice",
					type: "video",
					effects: [
						{
							id: "first",
							type: "colour-adjust",
							params: { brightness: 1 },
							enabled: true,
						},
						{
							id: "second",
							type: "colour-adjust",
							params: { brightness: 2 },
							enabled: true,
						},
					],
				},
			],
		};

		const updates = effectToTrackUpdates({
			track,
			sourceElementId: "source",
			effect,
			makeId: () => "new-effect",
		});

		expect(updates).toHaveLength(1);
		expect(updates[0].patch.effects).toEqual([
			{
				id: "first",
				type: "colour-adjust",
				params: { brightness: 10 },
				enabled: true,
			},
			{
				id: "second",
				type: "colour-adjust",
				params: { brightness: 2 },
				enabled: true,
			},
		]);
	});

	test("does not mutate the track or the effect", () => {
		const effect = colourAdjust({ brightness: 10 });
		const track = {
			id: "main",
			elements: [
				{ id: "source", type: "video", effects: [{ ...effect }] },
				{
					id: "plain",
					type: "video",
					effects: [
						{
							id: "keep",
							type: "colour-adjust",
							params: { brightness: -5 },
							enabled: true,
						},
					],
				},
			],
		};
		const before = JSON.stringify({ track, effect });

		const updates = effectToTrackUpdates({
			track,
			sourceElementId: "source",
			effect,
			makeId: () => "new-effect",
		});

		expect(JSON.stringify({ track, effect })).toBe(before);
		expect(track.elements[1].effects?.[0]?.params).not.toBe(effect.params);
		expect(updates).toHaveLength(1);
	});
});
