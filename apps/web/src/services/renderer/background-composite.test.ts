import { expect, test } from "bun:test";
import { compositeBackgroundPixels, samplePersonMask } from "./background-composite";
import { DEFAULT_BACKGROUND_PARAMETERS, resolveBackgroundParameters } from "@/effects/definitions/background";

test("a synthetic soft mask mixes treated background with unchanged subject and preserves alpha", () => {
	const source = new Uint8ClampedArray([200, 100, 50, 255, 200, 100, 50, 128, 200, 100, 50, 0]);
	const blurred = new Uint8ClampedArray([100, 80, 60, 255, 100, 80, 60, 255, 100, 80, 60, 255]);
	const output = compositeBackgroundPixels({
		source, blurred, width: 3, height: 1,
		// 0.65 is the midpoint of the mask choke (0.45-0.85), so it mixes subject and background evenly.
		mask: { data: new Float32Array([0, 0.65, 1]), width: 3, height: 1 },
		params: { ...DEFAULT_BACKGROUND_PARAMETERS, dim: 0.3 },
	});
	expect([...output]).toEqual([70, 56, 42, 255, 135, 78, 46, 128, 200, 100, 50, 0]);
});

test("a half-confident mask edge is treated as background, so no undimmed halo rings the subject", () => {
	const source = new Uint8ClampedArray([200, 100, 50, 255]);
	const blurred = new Uint8ClampedArray([100, 80, 60, 255]);
	const output = compositeBackgroundPixels({
		source, blurred, width: 1, height: 1,
		mask: { data: new Float32Array([0.5]), width: 1, height: 1 },
		params: { ...DEFAULT_BACKGROUND_PARAMETERS, dim: 0.3 },
	});
	expect([...output]).toEqual([76, 58, 42, 255]);
});

test("subject exposure is stops; desaturation and dim affect only the background", () => {
	const source = new Uint8ClampedArray([64, 32, 16, 255, 255, 0, 0, 255]);
	const output = compositeBackgroundPixels({
		source, blurred: source, width: 2, height: 1,
		mask: { data: new Float32Array([1, 0]), width: 2, height: 1 },
		params: { ...DEFAULT_BACKGROUND_PARAMETERS, subjectExposure: 1, desaturate: 1, dim: 0.5 },
	});
	expect([...output]).toEqual([128, 64, 32, 255, 27, 27, 27, 255]);
});

test("neutral controls are identity, and contrast minus one produces mid-grey only on subject", () => {
	const source = new Uint8ClampedArray([23, 140, 232, 127]);
	const mask = { data: new Float32Array([1]), width: 1, height: 1 };
	const args = { source, blurred: source, width: 1, height: 1, mask };
	expect(compositeBackgroundPixels({ ...args, params: DEFAULT_BACKGROUND_PARAMETERS })).toEqual(source);
	expect([...compositeBackgroundPixels({ ...args, params: { ...DEFAULT_BACKGROUND_PARAMETERS, subjectContrast: -1 } })]).toEqual([128, 128, 128, 127]);
});

test("remove background uses the person mask as an alpha matte over an opaque source", () => {
	const source = new Uint8ClampedArray([200, 100, 50, 255, 200, 100, 50, 255]);
	const blurred = new Uint8ClampedArray([100, 80, 60, 255, 100, 80, 60, 255]);
	const mask = { data: new Float32Array([1, 0]), width: 2, height: 1 };
	const args = { source, blurred, width: 2, height: 1, mask };
	const remove = (amount: number) =>
		compositeBackgroundPixels({ ...args, params: { ...DEFAULT_BACKGROUND_PARAMETERS, remove: amount } });

	const full = remove(1);
	expect([full[3], full[7]]).toEqual([255, 0]);
	expect([...full.subarray(0, 3)]).toEqual([200, 100, 50]);

	const half = remove(0.5);
	expect([half[3], half[7]]).toEqual([255, 128]);

	const off = remove(0);
	expect([off[3], off[7]]).toEqual([255, 255]);
	expect([...off]).toEqual([...compositeBackgroundPixels({ ...args, params: DEFAULT_BACKGROUND_PARAMETERS })]);
});

test("remove background keeps a semi-transparent person pixel at its source alpha", () => {
	const source = new Uint8ClampedArray([200, 100, 50, 100]);
	const output = compositeBackgroundPixels({
		source, blurred: source, width: 1, height: 1,
		mask: { data: new Float32Array([1]), width: 1, height: 1 },
		params: { ...DEFAULT_BACKGROUND_PARAMETERS, remove: 1 },
	});
	expect(output[3]).toBe(100);
});

test("remove resolves to zero when absent and keeps in-range values", () => {
	expect(resolveBackgroundParameters({}).remove).toBe(0);
	expect(resolveBackgroundParameters({ remove: 0.4 }).remove).toBe(0.4);
});

test("mask sampling bilinearly interpolates, clamps edges, and rejects incompatible dimensions", () => {
	const mask = { data: new Float32Array([0, 1, 1, 0]), width: 2, height: 2 };
	expect(samplePersonMask({ mask, x: 0.5, y: 0.5 })).toBe(0.5);
	expect(samplePersonMask({ mask, x: 0, y: 0 })).toBe(0);
	expect(samplePersonMask({ mask, x: 1, y: 0 })).toBe(1);
	expect(() => compositeBackgroundPixels({
		source: new Uint8ClampedArray(4), blurred: new Uint8ClampedArray(4),
		mask, width: 2, height: 1, params: DEFAULT_BACKGROUND_PARAMETERS,
	})).toThrow("dimensions");
});
