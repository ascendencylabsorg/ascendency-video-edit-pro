import { describe, expect, test } from "bun:test";
import { buildTransformFromParams, normaliseCrop } from "@/rendering";
import { resolveTransformAtTime } from "@/rendering/animation-values";

describe("clip crop", () => {
	test("no crop params means no crop", () => {
		const transform = buildTransformFromParams({ params: {} });
		expect(transform.crop).toEqual({
			left: 0,
			right: 0,
			top: 0,
			bottom: 0,
		});
	});

	test("a percent param becomes a fraction", () => {
		const transform = buildTransformFromParams({
			params: { "transform.cropLeft": 20 },
		});
		expect(transform.crop?.left).toBeCloseTo(0.2, 10);
		expect(transform.crop?.right).toBe(0);
	});

	test("an inset is clamped to 90%", () => {
		const transform = buildTransformFromParams({
			params: { "transform.cropLeft": 200 },
		});
		expect(transform.crop?.left).toBeCloseTo(0.9, 10);
	});

	test("opposing insets are scaled back to sum to 95%", () => {
		const transform = buildTransformFromParams({
			params: {
				"transform.cropLeft": 60,
				"transform.cropRight": 60,
			},
		});
		expect(transform.crop?.left).toBeCloseTo(0.475, 10);
		expect(transform.crop?.right).toBeCloseTo(0.475, 10);
	});

	test("a non-numeric param reads as no crop", () => {
		const transform = buildTransformFromParams({
			params: { "transform.cropLeft": "abc" },
		});
		expect(transform.crop?.left).toBe(0);
	});

	test("normaliseCrop clamps both axes independently", () => {
		expect(normaliseCrop({ left: 10, right: 10, top: 60, bottom: 60 })).toEqual(
			{
				left: 0.1,
				right: 0.1,
				top: 0.475,
				bottom: 0.475,
			},
		);
	});

	test("animation resolution keeps the crop", () => {
		const crop = { left: 0.2, right: 0.1, top: 0, bottom: 0.3 };
		const resolved = resolveTransformAtTime({
			baseTransform: {
				scaleX: 1,
				scaleY: 1,
				position: { x: 0, y: 0 },
				rotate: 0,
				crop,
			},
			animations: undefined,
			localTime: 0,
		});
		expect(resolved.crop).toEqual(crop);
	});
});
