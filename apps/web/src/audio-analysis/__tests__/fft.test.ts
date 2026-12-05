import { describe, expect, test } from "bun:test";
import { fftMagnitudes } from "../fft";

const argMax = (values: Float32Array): number => {
	let best = 0;
	for (let i = 1; i < values.length; i++) {
		if ((values[i] as number) > (values[best] as number)) best = i;
	}
	return best;
};

describe("fftMagnitudes", () => {
	test("resolves a pure cosine at its bin", () => {
		const n = 64;
		const frame = new Float32Array(n);
		for (let i = 0; i < n; i++) {
			frame[i] = Math.cos((2 * Math.PI * 8 * i) / n);
		}
		const magnitudes = fftMagnitudes(frame);
		expect(magnitudes.length).toBe(n / 2 + 1);
		expect(argMax(magnitudes)).toBe(8);
		expect(Math.abs((magnitudes[8] as number) - 32)).toBeLessThan(1e-3);
	});

	test("rejects a non power-of-two length", () => {
		expect(() => fftMagnitudes(new Float32Array(48))).toThrow(RangeError);
	});

	test("gives a flat spectrum for an impulse", () => {
		const frame = new Float32Array(16);
		frame[0] = 1;
		const magnitudes = fftMagnitudes(frame);
		expect(magnitudes.length).toBe(9);
		for (let k = 0; k < magnitudes.length; k++) {
			expect(Math.abs((magnitudes[k] as number) - 1)).toBeLessThan(1e-9);
		}
	});
});
