import { describe, expect, test } from "bun:test";
import { fftInPlace } from "..";
import { seededRandom } from "./signals";

const randomSignal = ({ length, seed }: { length: number; seed: number }) => {
	const random = seededRandom({ seed });
	const re = new Float64Array(length);
	for (let i = 0; i < length; i++) re[i] = random() * 2 - 1;
	return re;
};

describe("fftInPlace", () => {
	test("a forward then inverse transform restores the signal", () => {
		const length = 1024;
		const original = randomSignal({ length, seed: 3 });
		const re = Float64Array.from(original);
		const im = new Float64Array(length);

		fftInPlace({ re, im });
		fftInPlace({ re, im, inverse: true });

		let maxError = 0;
		for (let i = 0; i < length; i++) {
			maxError = Math.max(
				maxError,
				Math.abs((re[i] as number) - (original[i] as number)),
			);
			expect(Math.abs(im[i] as number)).toBeLessThan(1e-9);
		}
		expect(maxError).toBeLessThan(1e-9);
	});

	test("a cosine at bin 8 puts energy only at bins 8 and n-8", () => {
		const length = 1024;
		const re = new Float64Array(length);
		const im = new Float64Array(length);
		for (let i = 0; i < length; i++) {
			re[i] = Math.cos((2 * Math.PI * 8 * i) / length);
		}

		fftInPlace({ re, im });

		for (let k = 0; k < length; k++) {
			const power = (re[k] as number) ** 2 + (im[k] as number) ** 2;
			if (k === 8 || k === length - 8) {
				expect(Math.abs(Math.sqrt(power) - length / 2)).toBeLessThan(1e-6);
			} else {
				expect(power).toBeLessThan(1e-6);
			}
		}
	});

	test("rejects lengths that are not a power of two of at least 2", () => {
		for (const length of [0, 1, 3, 48, 1000, 1023]) {
			expect(() =>
				fftInPlace({
					re: new Float64Array(length),
					im: new Float64Array(length),
				}),
			).toThrow(RangeError);
		}
	});
});
