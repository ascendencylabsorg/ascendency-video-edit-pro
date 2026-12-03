import { describe, expect, test } from "bun:test";
import { CHOKE_HIGH, CHOKE_LOW, chokeMask } from "./background-composite";

/** The soft mask edge left a light halo of undimmed wall around the subject; the choke puts the edge on the person. */
describe("mask choke", () => {
	test("half-confident edge pixels are background; confident ones are the person", () => {
		expect(chokeMask({ probability: 0 })).toBe(0);
		expect(chokeMask({ probability: CHOKE_LOW })).toBe(0);
		expect(chokeMask({ probability: 0.4 })).toBe(0);
		expect(chokeMask({ probability: CHOKE_HIGH })).toBe(1);
		expect(chokeMask({ probability: 1 })).toBe(1);
	});

	test("the transition is smooth and increasing", () => {
		const samples = [0.5, 0.6, 0.65, 0.7, 0.8].map((probability) => chokeMask({ probability }));
		for (let i = 1; i < samples.length; i++) expect(samples[i]).toBeGreaterThan(samples[i - 1]);
		expect(chokeMask({ probability: (CHOKE_LOW + CHOKE_HIGH) / 2 })).toBeCloseTo(0.5, 6);
	});
});
