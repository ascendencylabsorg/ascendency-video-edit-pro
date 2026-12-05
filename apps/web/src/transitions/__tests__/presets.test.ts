import { describe, expect, test } from "bun:test";
/* eslint-disable opencut/prefer-object-params -- test fixtures read best with positional shorthand. */
import type { MediaTime } from "@/wasm";
import {
	CATEGORY_LABELS,
	CATEGORY_ORDER,
	groupPresets,
	parsePresets,
} from "../presets";
import type { TransitionPreset } from "../types";

// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- MediaTime is a plain number at runtime.
const mt = (value: number): MediaTime => value as MediaTime;

const FIXTURE = JSON.stringify([
	{
		id: "fade",
		name: "Fade",
		category: "basic",
		params: [{ name: "softness", kind: "float", default: 0.5, min: 0, max: 1 }],
	},
	{
		id: "push",
		name: "Push",
		category: "slide",
		params: [{ name: "direction", kind: "vec2", default: [1, 0] }],
	},
	{ id: "cube", name: "Cube", category: "3d", params: [] },
]);

const preset = (id: string, category: string): TransitionPreset => ({
	id,
	name: id,
	category,
	defaultDuration: mt(60_000),
	isOverlap: false,
	params: [],
});

describe("parsePresets", () => {
	test("gives every preset the half-second cut default and keeps its params", () => {
		const presets = parsePresets(FIXTURE);

		expect(presets.map((entry) => entry.id)).toEqual(["fade", "push", "cube"]);
		expect(presets.every((entry) => entry.defaultDuration === 60_000)).toBe(
			true,
		);
		expect(presets.every((entry) => entry.isOverlap === false)).toBe(true);

		expect(presets[0]).toEqual({
			id: "fade",
			name: "Fade",
			category: "basic",
			defaultDuration: mt(60_000),
			isOverlap: false,
			params: [
				{ name: "softness", kind: "float", default: 0.5, min: 0, max: 1 },
			],
		});
		expect(presets[1]?.params).toEqual([
			{ name: "direction", kind: "vec2", default: [1, 0] },
		]);
		expect(presets[2]?.params).toEqual([]);
	});

	test("unreadable JSON is an empty list", () => {
		expect(parsePresets("not json")).toEqual([]);
		expect(parsePresets("{}")).toEqual([]);
	});
});

describe("groupPresets", () => {
	test("known categories follow CATEGORY_ORDER and unknown ones come last", () => {
		const groups = groupPresets([
			preset("zoom-1", "zoom"),
			preset("basic-1", "basic"),
			preset("mystery-1", "mystery"),
			preset("basic-2", "basic"),
			preset("wipe-1", "wipe"),
		]);

		expect(groups.map((group) => group.category)).toEqual([
			"basic",
			"wipe",
			"zoom",
			"mystery",
		]);
		expect(groups.map((group) => group.label)).toEqual([
			"Basic",
			"Wipe",
			"Zoom",
			"mystery",
		]);
		expect(groups[0]?.presets.map((entry) => entry.id)).toEqual([
			"basic-1",
			"basic-2",
		]);
	});

	test("every known category is listed in CATEGORY_ORDER with a label", () => {
		expect(CATEGORY_ORDER).toEqual([
			"basic",
			"slide",
			"wipe",
			"zoom",
			"camera",
			"light",
			"glitch",
			"shape",
			"3d",
			"stylised",
		]);
		expect(CATEGORY_LABELS["3d"]).toBe("3D");
		expect(CATEGORY_LABELS.stylised).toBe("Stylised");
		expect(CATEGORY_LABELS.camera).toBe("Camera");
		expect(CATEGORY_LABELS.light).toBe("Light");
		expect(CATEGORY_LABELS.glitch).toBe("Glitch");
	});
});
