import { describe, expect, test } from "bun:test";
import { LOOKS, resolveGrade } from "@/colour/looks";
import { buildCinematicLookPasses, cinematicLookEffectDefinition } from "@/effects/definitions/cinematic-look";
import type { NumberParamDefinition } from "@/params";

function strengthParam(): NumberParamDefinition {
	const param = cinematicLookEffectDefinition.params.find((candidate) => candidate.key === "strength");
	if (!param || param.type !== "number") {
		throw new Error("cinematic look is missing its strength number param");
	}
	return param;
}

describe("cinematic look intensity", () => {
	test("exposes Strength as Intensity on a 0-100 display scale", () => {
		const param = strengthParam();

		expect(param.label).toBe("Intensity");
		expect(param.default).toBe(1);
		expect(param.displayMultiplier).toBe(100);
		expect(param.min).toBe(0);
		expect(param.max).toBe(100);
		expect(param.step).toBe(1);
		expect(param.unit).toBeUndefined();
	});

	test("keeps the stored strength in 0..1", () => {
		const passes = buildCinematicLookPasses({ effectParams: { strength: 0.5 } });
		const gradeB = passes[0].uniforms.u_grade_b;
		if (!Array.isArray(gradeB)) {
			throw new Error("expected u_grade_b to be a vector uniform");
		}
		const expected = resolveGrade({ look: LOOKS[0], adjustments: { strength: 0.5 } });

		expect(gradeB[2]).toBe(expected.strength);
	});
});
