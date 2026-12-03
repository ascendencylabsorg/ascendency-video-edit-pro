import { describe, expect, test } from "bun:test";
import { personMaskFromAlphas } from "./person-segmentation";

describe("person segmentation output", () => {
	test("copies soft foreground probabilities before tensor disposal", () => {
		const alphas = new Float32Array([0, 0.25, 0.75, 1]);
		const mask = personMaskFromAlphas({ data: alphas, dims: [1, 1, 2, 2] });
		alphas.fill(0);
		expect(Array.from(mask.data)).toEqual([0, 0.25, 0.75, 1]);
		expect([mask.width, mask.height]).toEqual([2, 2]);
	});

	test("clamps small numeric overshoots", () => {
		const mask = personMaskFromAlphas({
			data: new Float32Array([-0.001, 1.001]),
			dims: [1, 1, 1, 2],
		});
		expect(Array.from(mask.data)).toEqual([0, 1]);
	});

	test("rejects wrong layout, missing pixels, and non-finite output", () => {
		for (const dims of [[1, 2, 2, 1], [1, 1, 2], [1, 1, 0, 4], [2, 1, 2, 2]]) {
			expect(() => personMaskFromAlphas({ data: new Float32Array(4), dims })).toThrow();
		}
		expect(() => personMaskFromAlphas({
			data: new Float32Array(3), dims: [1, 1, 2, 2],
		})).toThrow();
		expect(() => personMaskFromAlphas({
			data: new Float32Array([Number.NaN]), dims: [1, 1, 1, 1],
		})).toThrow();
	});
});
