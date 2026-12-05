import { describe, expect, test } from "bun:test";
import {
	DEFAULT_RELIGHT_PARAMETERS,
	RELIGHT_PRESETS,
	relightPresetParams,
	resolveRelightParameters,
	type RelightParameters,
} from "@/effects/definitions/relight";
import type { PersonMask } from "@/services/renderer/background-composite";
import { blurMask, lightAt, normalsFromMask, relightPixels } from "../shading";

const SIZE = 33;
const CENTRE = Math.floor(SIZE / 2);
const DISC_RADIUS = 12;

/** Solid disc in the middle of the frame, the way a person's torso reads in the mask. */
function discMask(): PersonMask {
	const data = new Float32Array(SIZE * SIZE);
	for (let y = 0; y < SIZE; y++) {
		for (let x = 0; x < SIZE; x++) {
			const distance = Math.hypot(x - CENTRE, y - CENTRE);
			data[y * SIZE + x] = distance <= DISC_RADIUS ? 1 : 0;
		}
	}
	return { data, width: SIZE, height: SIZE };
}

function params(overrides: Partial<RelightParameters> = {}): RelightParameters {
	return { ...DEFAULT_RELIGHT_PARAMETERS, ...overrides };
}

function greyFrame({
	size,
	value,
}: {
	size: number;
	value: number;
}): Uint8ClampedArray {
	return new Uint8ClampedArray(size * size * 4)
		.fill(value)
		.map((channel, index) => (index % 4 === 3 ? 255 : channel));
}

describe("normalsFromMask", () => {
	test("a centred disc points outward on both sides", () => {
		const normals = normalsFromMask({
			mask: blurMask({ mask: discMask(), radius: 3 }),
		});
		const row = CENTRE;
		// Just inside the blurred rim, where the mask gradient is steepest.
		const left = row * SIZE + (CENTRE - DISC_RADIUS + 2);
		const right = row * SIZE + (CENTRE + DISC_RADIUS - 2);

		expect(normals.nx[left]).toBeLessThan(0);
		expect(normals.nx[right]).toBeGreaterThan(0);
		// The centre faces the camera, the rim can never face away from it.
		const centre = CENTRE * SIZE + CENTRE;
		expect(normals.nz[centre]).toBeCloseTo(1, 5);
		expect(normals.nz[left]).toBeGreaterThanOrEqual(0);
	});

	test("every normal is a unit vector", () => {
		const normals = normalsFromMask({
			mask: blurMask({ mask: discMask(), radius: 3 }),
		});
		for (let index = 0; index < normals.nx.length; index++) {
			const length = Math.hypot(
				normals.nx[index],
				normals.ny[index],
				normals.nz[index],
			);
			expect(length).toBeCloseTo(1, 4);
		}
	});
});

describe("lightAt", () => {
	test("light from the right (angle 0) is brighter on the disc's right edge", () => {
		const normals = normalsFromMask({
			mask: blurMask({ mask: discMask(), radius: 3 }),
		});
		const row = CENTRE;
		const left = row * SIZE + (CENTRE - DISC_RADIUS + 2);
		const right = row * SIZE + (CENTRE + DISC_RADIUS - 2);
		const brightness = ({ index }: { index: number }) =>
			lightAt({
				nx: normals.nx[index],
				ny: normals.ny[index],
				nz: normals.nz[index],
				angle: 0,
				rim: false,
			});

		expect(brightness({ index: right })).toBeGreaterThan(
			brightness({ index: left }),
		);
	});

	test("rim mode darkens the parts of the subject facing the camera", () => {
		const facing = lightAt({ nx: 0, ny: 0, nz: 1, angle: 90, rim: true });
		const edge = lightAt({ nx: 0.95, ny: 0, nz: 0.31, angle: 90, rim: true });
		expect(facing).toBe(0);
		expect(edge).toBeGreaterThan(facing);
	});

	test("is bounded to 0..1", () => {
		expect(lightAt({ nx: -1, ny: 0, nz: 0, angle: 0, rim: false })).toBe(0);
		expect(
			lightAt({ nx: 1, ny: 0, nz: 0, angle: 0, rim: false }),
		).toBeLessThanOrEqual(1);
	});
});

describe("relightPixels", () => {
	test("leaves a pixel with mask 0 byte-identical and alpha untouched", () => {
		const rgba = new Uint8ClampedArray([200, 100, 50, 255, 200, 100, 50, 128]);
		const output = relightPixels({
			rgba,
			width: 2,
			height: 1,
			mask: { data: new Float32Array([0, 1]), width: 2, height: 1 },
			params: params({ strength: 1, warmth: 0.5 }),
		});

		expect([...output.slice(0, 4)]).toEqual([200, 100, 50, 255]);
		expect(output[4]).toBeGreaterThan(200);
		expect(output[7]).toBe(128);
	});

	test("strength 0 and ambient 0 is the identity even when tinted", () => {
		const rgba = new Uint8ClampedArray([23, 140, 232, 127, 12, 34, 56, 0]);
		const output = relightPixels({
			rgba,
			width: 2,
			height: 1,
			mask: { data: new Float32Array([1, 1]), width: 2, height: 1 },
			params: params({ strength: 0, ambient: 0, warmth: 0.6 }),
		});

		expect(output).toEqual(rgba);
	});

	test("warm pushes a grey person pixel red and pulls blue back", () => {
		const rgba = new Uint8ClampedArray([100, 100, 100, 255]);
		const mask: PersonMask = {
			data: new Float32Array([1]),
			width: 1,
			height: 1,
		};
		const neutral = relightPixels({
			rgba,
			width: 1,
			height: 1,
			mask,
			params: params({ strength: 0.8, warmth: 0 }),
		});
		const warm = relightPixels({
			rgba,
			width: 1,
			height: 1,
			mask,
			params: params({ strength: 0.8, warmth: 0.6 }),
		});

		expect(warm[0]).toBeGreaterThan(neutral[0]);
		expect(warm[2]).toBeLessThan(neutral[2]);
		expect(warm[0]).toBeGreaterThan(warm[2]);
	});

	test("cool does the reverse of warm", () => {
		const rgba = new Uint8ClampedArray([100, 100, 100, 255]);
		const mask: PersonMask = {
			data: new Float32Array([1]),
			width: 1,
			height: 1,
		};
		const neutral = relightPixels({
			rgba,
			width: 1,
			height: 1,
			mask,
			params: params({ strength: 0.8, warmth: 0 }),
		});
		const cool = relightPixels({
			rgba,
			width: 1,
			height: 1,
			mask,
			params: params({ strength: 0.8, warmth: -0.6 }),
		});

		expect(cool[0]).toBeLessThan(neutral[0]);
		expect(cool[2]).toBeGreaterThan(neutral[2]);
	});

	test("ambient exposure lifts only the subject and never clips past 255", () => {
		const rgba = greyFrame({ size: 2, value: 200 });
		const output = relightPixels({
			rgba,
			width: 2,
			height: 2,
			mask: { data: new Float32Array([1, 1, 0, 0]), width: 2, height: 2 },
			params: params({ strength: 1, ambient: 1 }),
		});

		expect(output[0]).toBe(255);
		expect(output[8]).toBe(200);
	});

	test("rejects frames whose dimensions disagree with the mask", () => {
		expect(() =>
			relightPixels({
				rgba: new Uint8ClampedArray(4),
				width: 2,
				height: 1,
				mask: { data: new Float32Array([1]), width: 1, height: 1 },
				params: params(),
			}),
		).toThrow("dimensions");
	});
});

describe("resolveRelightParameters", () => {
	test("clamps every slider and supplies the documented defaults", () => {
		expect(resolveRelightParameters({ params: {} })).toEqual(
			DEFAULT_RELIGHT_PARAMETERS,
		);
		expect(
			resolveRelightParameters({
				params: {
					angle: 999,
					strength: 4,
					softness: -2,
					warmth: -9,
					ambient: 9,
					rim: true,
				},
			}),
		).toEqual({
			angle: 360,
			strength: 1,
			softness: 0,
			warmth: -1,
			ambient: 1,
			rim: true,
		});
		expect(
			resolveRelightParameters({ params: { angle: Number.NaN } }).angle,
		).toBe(315);
	});

	test("every preset pinpoints a light direction and clears rim except back", () => {
		expect(Object.keys(RELIGHT_PRESETS)).toEqual([
			"natural",
			"studio",
			"side",
			"back",
			"warm",
			"cool",
		]);
		expect(relightPresetParams({ preset: "back" }).rim).toBe(true);
		expect(relightPresetParams({ preset: "natural" })).toEqual({
			angle: 315,
			strength: 0.35,
			softness: 0.7,
			warmth: 0.1,
			rim: false,
		});
	});
});
