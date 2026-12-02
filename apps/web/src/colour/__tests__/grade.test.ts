import { describe, expect, test } from "bun:test";
import { gradePixel, linearToSrgb, NEUTRAL_GRADE, srgbToLinear, whiteBalanceGains, type GradeParameters } from "@/colour/grade";
import { findLook, LOOKS, resolveGrade } from "@/colour/looks";

const grey = (v: number) => [v, v, v] as [number, number, number];
const close = ({ a, b, tolerance = 1e-6 }: { a: readonly number[]; b: readonly number[]; tolerance?: number }) =>
	a.every((value, index) => Math.abs(value - b[index]) <= tolerance);
const withParams = (overrides: Partial<GradeParameters>): GradeParameters => ({ ...NEUTRAL_GRADE, ...overrides });

describe("transfer functions", () => {
	test("sRGB encode and decode are inverses across the range", () => {
		for (let i = 0; i <= 20; i += 1) {
			const v = i / 20;
			expect(Math.abs(linearToSrgb(srgbToLinear(v)) - v)).toBeLessThan(1e-9);
		}
	});
});

describe("gradePixel", () => {
	test("neutral parameters are an exact identity", () => {
		for (const pixel of [grey(0), grey(0.5), grey(1), [0.9, 0.2, 0.4] as [number, number, number]]) {
			expect(close({ a: gradePixel({ rgb: pixel, params: NEUTRAL_GRADE }), b: pixel, tolerance: 1e-9 })).toBe(true);
		}
	});

	test("strength 0 returns the original pixel, whatever the look", () => {
		const look = resolveGrade({ look: LOOKS[1], adjustments: { strength: 0 } });
		expect(close({ a: gradePixel({ rgb: [0.3, 0.6, 0.2], params: look }), b: [0.3, 0.6, 0.2], tolerance: 1e-12 })).toBe(true);
	});

	test("one stop of exposure doubles linear light", () => {
		const [r] = gradePixel({ rgb: grey(0.4), params: withParams({ exposure: 1 }) });
		expect(srgbToLinear(r)).toBeCloseTo(srgbToLinear(0.4) * 2, 6);
	});

	test("contrast pivots on 18% grey: mid-grey stays put, shadows darken, highlights brighten", () => {
		const mid = linearToSrgb(0.18);
		expect(gradePixel({ rgb: grey(mid), params: withParams({ contrast: 0.5 }) })[0]).toBeCloseTo(mid, 9);
		expect(gradePixel({ rgb: grey(0.2), params: withParams({ contrast: 0.5 }) })[0]).toBeLessThan(0.2);
		expect(gradePixel({ rgb: grey(0.8), params: withParams({ contrast: 0.5 }) })[0]).toBeGreaterThan(0.8);
	});

	test("white balance keeps grey's luminance while warming or cooling it", () => {
		const [r, g, b] = whiteBalanceGains({ temperature: 0.5, tint: 0 });
		expect(0.2126 * r + 0.7152 * g + 0.0722 * b).toBeCloseTo(1, 12);
		const warm = gradePixel({ rgb: grey(0.5), params: withParams({ temperature: 0.5 }) });
		expect(warm[0]).toBeGreaterThan(warm[2]);
		const cool = gradePixel({ rgb: grey(0.5), params: withParams({ temperature: -0.5 }) });
		expect(cool[2]).toBeGreaterThan(cool[0]);
	});

	test("saturation -1 produces neutral greys", () => {
		const [r, g, b] = gradePixel({ rgb: [0.8, 0.3, 0.1], params: withParams({ saturation: -1 }) });
		expect(Math.abs(r - g)).toBeLessThan(1e-9);
		expect(Math.abs(g - b)).toBeLessThan(1e-9);
	});

	test("the shoulder keeps white at white and lifts nothing above it", () => {
		expect(gradePixel({ rgb: grey(1), params: withParams({ shoulder: 0.5 }) })[0]).toBeCloseTo(1, 9);
		const bright = gradePixel({ rgb: grey(1), params: withParams({ shoulder: 0.5, exposure: 1 }) });
		expect(bright[0]).toBeLessThanOrEqual(1);
	});
});

describe("looks", () => {
	test("every look is registered once per version and stays inside safe bounds", () => {
		const keys = LOOKS.map((look) => `${look.id}@${look.version}`);
		expect(new Set(keys).size).toBe(keys.length);
		for (const look of LOOKS) {
			expect(findLook({ id: look.id, version: look.version })).toBe(look);
			const out = gradePixel({ rgb: [0.5, 0.4, 0.3], params: look.base });
			for (const channel of out) expect(channel >= 0 && channel <= 1).toBe(true);
		}
	});

	test("looks are genuinely distinct on a skin-tone and a sky sample", () => {
		const samples: [number, number, number][] = [
			[0.78, 0.57, 0.47],
			[0.45, 0.62, 0.86],
		];
		const signatures = LOOKS.map((look) => samples.flatMap((pixel) => gradePixel({ rgb: pixel, params: look.base })));
		for (let i = 0; i < signatures.length; i += 1) {
			for (let j = i + 1; j < signatures.length; j += 1) {
				const distance = Math.hypot(...signatures[i].map((value, k) => value - signatures[j][k]));
				expect(distance).toBeGreaterThan(0.05);
			}
		}
	});

	test("Warm Analogue warms, Steel Documentary cools, Editorial Mono removes colour", () => {
		const sample: [number, number, number] = [0.5, 0.5, 0.5];
		const warm = gradePixel({ rgb: sample, params: findLook({ id: "warm_analogue", version: 1 })!.base });
		const steel = gradePixel({ rgb: sample, params: findLook({ id: "steel_documentary", version: 1 })!.base });
		const mono = gradePixel({ rgb: [0.8, 0.3, 0.1], params: findLook({ id: "editorial_mono", version: 1 })!.base });
		expect(warm[0] - warm[2]).toBeGreaterThan(0.05);
		expect(steel[2] - steel[0]).toBeGreaterThan(0.02);
		expect(Math.max(...mono) - Math.min(...mono)).toBeLessThan(1e-9);
	});

	test("adjustments layer on the look and are clamped", () => {
		const look = findLook({ id: "warm_analogue", version: 1 })!;
		const resolved = resolveGrade({ look, adjustments: { temperature: 5, strength: 2 } });
		expect(resolved.temperature).toBe(1);
		expect(resolved.strength).toBe(1);
	});
});

describe("cinematic-look effect definition", () => {
	test("builds one colour-grade pass whose uniforms follow the contract", async () => {
		const { buildCinematicLookPasses } = await import("@/effects/definitions/cinematic-look");
		const [pass, ...rest] = buildCinematicLookPasses({ effectParams: { look: "warm_analogue@1", strength: 0.65, exposure: 0.25 } });
		expect(rest).toHaveLength(0);
		expect(pass.shader).toBe("colour-grade");
		const look = findLook({ id: "warm_analogue", version: 1 })!;
		expect(pass.uniforms.u_grade_a).toEqual([look.base.exposure + 0.25, look.base.temperature, look.base.tint, look.base.contrast]);
		expect(pass.uniforms.u_grade_b).toEqual([look.base.saturation, look.base.shoulder, 0.65, 0]);
		expect(pass.uniforms.u_shadow_tint).toEqual([...look.base.shadowTint, 0]);
		expect(pass.uniforms.u_highlight_tint).toEqual([...look.base.highlightTint, 0]);
	});

	test("an unknown look key falls back to the house look rather than failing to render", async () => {
		const { buildCinematicLookPasses } = await import("@/effects/definitions/cinematic-look");
		expect(buildCinematicLookPasses({ effectParams: { look: "missing@9" } })[0].uniforms.u_grade_b).toEqual([LOOKS[0].base.saturation, LOOKS[0].base.shoulder, 1, 0]);
	});
});
