import { describe, expect, test } from "bun:test";
import type { ParamValues } from "@/params";
import type { TextElement, VideoElement } from "@/timeline";
import { DEFAULTS } from "@/timeline/defaults";
import { ZERO_MEDIA_TIME, mediaTime } from "@/wasm";
import { TEXT_STYLE_KEYS, textStyleToTrackUpdates } from "../style-to-all";

function textElement({
	id,
	params,
}: {
	id: string;
	params: ParamValues;
}): TextElement {
	return {
		...DEFAULTS.text.element,
		id,
		name: id,
		duration: mediaTime({ ticks: 3000 }),
		params: { ...DEFAULTS.text.element.params, ...params },
	};
}

function videoElement({ id }: { id: string }): VideoElement {
	return {
		type: "video",
		id,
		name: id,
		mediaId: "media-1",
		duration: mediaTime({ ticks: 3000 }),
		startTime: ZERO_MEDIA_TIME,
		trimStart: ZERO_MEDIA_TIME,
		trimEnd: ZERO_MEDIA_TIME,
		params: {},
	};
}

function patchFor({
	updates,
	elementId,
}: {
	updates: ReturnType<typeof textStyleToTrackUpdates>;
	elementId: string;
}) {
	return updates.find((update) => update.elementId === elementId)?.patch;
}

describe("textStyleToTrackUpdates", () => {
	test("patches every other text clip on the track and leaves video alone", () => {
		const track = {
			id: "text-track",
			elements: [
				textElement({
					id: "source",
					params: { content: "Source", fontSize: 30, color: "#FF0000" },
				}),
				textElement({ id: "second", params: { content: "Second" } }),
				textElement({ id: "third", params: { content: "Third" } }),
				videoElement({ id: "clip" }),
			],
		};

		const updates = textStyleToTrackUpdates({
			track,
			sourceElementId: "source",
		});

		expect(updates).toHaveLength(2);
		expect(updates.map((update) => update.elementId).sort()).toEqual([
			"second",
			"third",
		]);
		expect(updates.every((update) => update.trackId === "text-track")).toBe(
			true,
		);
		expect(patchFor({ updates, elementId: "second" })?.params).toEqual({
			fontSize: 30,
			color: "#FF0000",
		});
	});

	test("never puts content, position or other non-style params in a patch", () => {
		const track = {
			id: "text-track",
			elements: [
				textElement({
					id: "source",
					params: {
						content: "Source",
						fontSize: 30,
						"transform.positionX": 120,
						"transform.positionY": -40,
					},
				}),
				textElement({ id: "second", params: { content: "Second" } }),
			],
		};

		const patch = patchFor({
			updates: textStyleToTrackUpdates({
				track,
				sourceElementId: "source",
			}),
			elementId: "second",
		});

		expect(patch).toBeDefined();
		const patchKeys = Object.keys(patch?.params ?? {});
		const styleKeys: readonly string[] = TEXT_STYLE_KEYS;
		expect(patchKeys.length).toBeGreaterThan(0);
		expect(patchKeys.every((key) => styleKeys.includes(key))).toBe(true);
		expect(patch?.params).not.toHaveProperty("content");
		expect(patch?.params).not.toHaveProperty("transform.positionX");
		expect(patch?.params).not.toHaveProperty("transform.positionY");
	});

	test("skips a text clip that already has the same style", () => {
		const track = {
			id: "text-track",
			elements: [
				textElement({
					id: "source",
					params: { content: "One", fontSize: 12, fontWeight: "bold" },
				}),
				textElement({
					id: "same",
					params: { content: "Two", fontSize: 12, fontWeight: "bold" },
				}),
			],
		};

		expect(
			textStyleToTrackUpdates({ track, sourceElementId: "source" }),
		).toEqual([]);
	});

	test("copies stroke, background, shadow and glow keys", () => {
		const track = {
			id: "text-track",
			elements: [
				textElement({
					id: "source",
					params: {
						content: "Source",
						"stroke.enabled": true,
						"stroke.color": "#000000",
						"stroke.width": 0.2,
						"background.enabled": true,
						"background.color": "#112233CC",
						"background.cornerRadius": 8,
						"shadow.enabled": true,
						"shadow.blur": 0.2,
						"glow.enabled": true,
						"glow.color": "#00FF88CC",
						"glow.size": 0.5,
					},
				}),
				textElement({ id: "second", params: { content: "Second" } }),
			],
		};

		const patch = patchFor({
			updates: textStyleToTrackUpdates({
				track,
				sourceElementId: "source",
			}),
			elementId: "second",
		});

		expect(patch?.params).toMatchObject({
			"stroke.enabled": true,
			"stroke.color": "#000000",
			"stroke.width": 0.2,
			"background.enabled": true,
			"background.color": "#112233CC",
			"background.cornerRadius": 8,
			"shadow.enabled": true,
			"shadow.blur": 0.2,
			"glow.enabled": true,
			"glow.color": "#00FF88CC",
			"glow.size": 0.5,
		});
	});

	test("does not copy the typewriter reveal or touch keyframes", () => {
		const track = {
			id: "text-track",
			elements: [
				textElement({
					id: "source",
					params: { content: "Source", fontSize: 24, reveal: 40 },
				}),
				textElement({
					id: "second",
					params: { content: "Second", reveal: 100 },
				}),
			],
		};

		const patch = patchFor({
			updates: textStyleToTrackUpdates({
				track,
				sourceElementId: "source",
			}),
			elementId: "second",
		});

		expect(patch?.params.fontSize).toBe(24);
		expect(patch?.params).not.toHaveProperty("reveal");
		expect(patch).not.toHaveProperty("animations");
	});

	test("a keyframed style copies only the static value", () => {
		const keyframedSource: TextElement = {
			...textElement({
				id: "source",
				params: { content: "Source", "background.paddingX": 10 },
			}),
			animations: {
				"background.paddingX": {
					keys: [
						{
							id: "keyframe-1",
							time: ZERO_MEDIA_TIME,
							value: 5,
							segmentToNext: "linear",
							tangentMode: "auto",
						},
					],
				},
			},
		};
		const track = {
			id: "text-track",
			elements: [
				keyframedSource,
				textElement({ id: "second", params: { content: "Second" } }),
			],
		};

		const patch = patchFor({
			updates: textStyleToTrackUpdates({
				track,
				sourceElementId: "source",
			}),
			elementId: "second",
		});

		expect(patch?.params["background.paddingX"]).toBe(10);
		expect(patch).not.toHaveProperty("animations");
	});
});
