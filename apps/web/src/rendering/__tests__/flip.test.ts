import { describe, expect, test } from "bun:test";
import { buildTransformFromParams, combineFlip } from "@/rendering";
import { resolveTransformAtTime } from "@/rendering/animation-values";

describe("clip flip", () => {
	test("no flip params means no flip", () => {
		const transform = buildTransformFromParams({ params: {} });
		expect(transform.flipX).toBe(false);
		expect(transform.flipY).toBe(false);
	});

	test("Flip horizontal on flips X only", () => {
		const transform = buildTransformFromParams({
			params: { "transform.flipX": true },
		});
		expect(transform.flipX).toBe(true);
		expect(transform.flipY).toBe(false);
	});

	test("only a real true counts", () => {
		const transform = buildTransformFromParams({
			params: { "transform.flipX": "true" },
		});
		expect(transform.flipX).toBe(false);
	});

	test("animation resolution keeps the flip", () => {
		const resolved = resolveTransformAtTime({
			baseTransform: {
				scaleX: 1,
				scaleY: 1,
				position: { x: 0, y: 0 },
				rotate: 0,
				flipX: true,
				flipY: true,
			},
			animations: undefined,
			localTime: 0,
		});
		expect(resolved.flipX).toBe(true);
		expect(resolved.flipY).toBe(true);
	});

	test("a negative scale and a flip cancel out", () => {
		expect(combineFlip({ negativeScale: false, flipped: false })).toBe(false);
		expect(combineFlip({ negativeScale: false, flipped: true })).toBe(true);
		expect(combineFlip({ negativeScale: true, flipped: false })).toBe(true);
		expect(combineFlip({ negativeScale: true, flipped: true })).toBe(false);
	});
});
