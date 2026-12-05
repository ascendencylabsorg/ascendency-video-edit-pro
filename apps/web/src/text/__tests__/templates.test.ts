import { describe, expect, test } from "bun:test";
import { MOTION_PRESETS } from "@/motion/presets";
import { TEXT_PRESETS, textPresetRaw } from "../presets";
import { TEXT_TEMPLATES, planTemplate } from "../templates";
import { mediaTime } from "@/wasm";

const CANVAS = { width: 1920, height: 1080 };
const START = mediaTime({ ticks: 0 });

describe("text templates", () => {
	test("offers six templates", () => {
		expect(TEXT_TEMPLATES.length).toBe(6);
	});

	test("template ids are unique", () => {
		const ids = TEXT_TEMPLATES.map((template) => template.id);
		expect(new Set(ids).size).toBe(ids.length);
	});

	test("no two templates share the same preset pair", () => {
		const pairs = TEXT_TEMPLATES.map(
			(template) => `${template.styleId}:${template.motionPresetId}`,
		);
		expect(new Set(pairs).size).toBe(pairs.length);
	});

	test("every style id is an existing text preset", () => {
		const styleIds = new Set(TEXT_PRESETS.map((preset) => preset.id));
		for (const template of TEXT_TEMPLATES) {
			expect(styleIds.has(template.styleId)).toBe(true);
		}
	});

	test("every motion preset id is an existing motion preset", () => {
		const motionIds = new Set(MOTION_PRESETS.map((preset) => preset.id));
		for (const template of TEXT_TEMPLATES) {
			expect(motionIds.has(template.motionPresetId)).toBe(true);
		}
	});
});

describe("planTemplate", () => {
	test("builds the element the style preset itself builds", () => {
		for (const template of TEXT_TEMPLATES) {
			const { element } = planTemplate({
				template,
				startTime: START,
				canvas: CANVAS,
			});
			const preset = TEXT_PRESETS.find(
				(candidate) => candidate.id === template.styleId,
			);
			expect(preset).toBeDefined();
			expect(element.type).toBe("text");
			expect(element.params).toMatchObject(preset?.params ?? {});
			// The builder also fills in registry defaults, so the preset's own
			// values are a subset of the element's params.
			expect(element.params).toMatchObject(
				textPresetRaw({ id: template.styleId }).params,
			);
			expect(element.startTime).toBe(START);
		}
	});

	test("returns at least one In plan for every template", () => {
		for (const template of TEXT_TEMPLATES) {
			const { plans } = planTemplate({
				template,
				startTime: START,
				canvas: CANVAS,
			});
			expect(plans.length).toBeGreaterThan(0);
			for (const plan of plans) {
				expect(plan.keys.length).toBeGreaterThan(0);
			}
		}
	});

	test("plans start at the clip start and stay inside it", () => {
		for (const template of TEXT_TEMPLATES) {
			const { element, plans } = planTemplate({
				template,
				startTime: START,
				canvas: CANVAS,
			});
			for (const plan of plans) {
				for (const key of plan.keys) {
					expect(key.time).toBeGreaterThanOrEqual(0);
					expect(key.time).toBeLessThanOrEqual(element.duration);
				}
			}
		}
	});
});
