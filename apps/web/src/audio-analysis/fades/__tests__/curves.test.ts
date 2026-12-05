import { describe, expect, it } from "bun:test";
import {
	FADE_SHAPES,
	LOG_FADE_FLOOR_DB,
	type FadeShape,
	applyFade,
	crossfadeGains,
	fadeInGain,
	fadeOutGain,
} from "..";

const SHAPES: readonly FadeShape[] = [
	"linear",
	"equal-power",
	"logarithmic",
	"s-curve",
];

describe("FADE_SHAPES", () => {
	it("lists every shape once", () => {
		expect(FADE_SHAPES).toEqual([
			"linear",
			"equal-power",
			"logarithmic",
			"s-curve",
		]);
	});

	it("has a -60 dB logarithmic floor", () => {
		expect(LOG_FADE_FLOOR_DB).toBe(-60);
	});
});

describe("fadeInGain", () => {
	for (const shape of SHAPES) {
		it(`${shape} runs from silence to unity`, () => {
			expect(fadeInGain({ shape, x: 0 })).toBe(0);
			expect(fadeInGain({ shape, x: 1 })).toBe(1);
		});

		it(`${shape} clamps progress outside 0..1`, () => {
			expect(fadeInGain({ shape, x: -1 })).toBe(fadeInGain({ shape, x: 0 }));
			expect(fadeInGain({ shape, x: 2 })).toBe(fadeInGain({ shape, x: 1 }));
		});

		it(`${shape} never decreases across the whole fade`, () => {
			let previous = fadeInGain({ shape, x: 0 });

			for (let step = 1; step <= 100; step++) {
				const gain = fadeInGain({ shape, x: step / 100 });
				expect(gain).toBeGreaterThanOrEqual(previous);
				previous = gain;
			}
		});
	}
});

describe("fadeOutGain", () => {
	for (const shape of SHAPES) {
		it(`${shape} runs from unity to silence`, () => {
			expect(fadeOutGain({ shape, x: 0 })).toBe(1);
			expect(fadeOutGain({ shape, x: 1 })).toBe(0);
		});
	}
});

describe("crossfadeGains", () => {
	it("equal-power keeps constant power across the crossfade", () => {
		for (let step = 0; step <= 20; step++) {
			const { from, to } = crossfadeGains({
				shape: "equal-power",
				x: step / 20,
			});
			expect(from ** 2 + to ** 2).toBeCloseTo(1, 12);
		}
	});

	it("equal-power has both sides at root two over two in the middle", () => {
		const { from, to } = crossfadeGains({ shape: "equal-power", x: 0.5 });

		expect(from).toBeCloseTo(0.7071, 4);
		expect(to).toBeCloseTo(0.7071, 4);
	});

	it("linear keeps a constant sum across the crossfade", () => {
		for (let step = 0; step <= 100; step++) {
			const { from, to } = crossfadeGains({ shape: "linear", x: step / 100 });
			expect(from + to).toBeCloseTo(1, 12);
		}
	});
});

describe("fade shapes", () => {
	it("logarithmic sits 30 dB down halfway through", () => {
		expect(fadeInGain({ shape: "logarithmic", x: 0.5 })).toBeCloseTo(
			10 ** (-30 / 20),
			12,
		);
	});

	it("s-curve eases in at a quarter of the way", () => {
		expect(fadeInGain({ shape: "s-curve", x: 0.25 })).toBeCloseTo(0.146447, 6);
	});
});

describe("applyFade", () => {
	it("fades 1000 ones at 1000 Hz with linear in 0.1 s and out 0.2 s", () => {
		const samples = new Float32Array(1000).fill(1);
		const copy = new Float32Array(samples);

		const faded = applyFade({
			samples: samples,
			sampleRate: 1000,
			inSeconds: 0.1,
			outSeconds: 0.2,
			shape: "linear",
		});

		expect(faded).not.toBe(samples);
		expect(samples).toEqual(copy);

		expect(faded[0]).toBeCloseTo(0, 6);
		expect(faded[50]).toBeCloseTo(0.5, 6);
		for (let i = 100; i < 800; i++) {
			expect(faded[i]).toBe(1);
		}
		expect(faded[800]).toBeCloseTo(1, 6);
		expect(faded[900]).toBeCloseTo(0.5, 6);
	});

	it("scales overlapping fades down proportionally", () => {
		const faded = applyFade({
			samples: new Float32Array(100).fill(1),
			sampleRate: 1000,
			inSeconds: 0.08,
			outSeconds: 0.08,
			shape: "linear",
		});

		// 80 + 80 samples do not fit in 100, so each becomes 50.
		expect(faded[0]).toBeCloseTo(0, 6);
		expect(faded[25]).toBeCloseTo(0.5, 6);
		expect(faded[49]).toBeCloseTo(49 / 50, 6);
		expect(faded[50]).toBeCloseTo(1, 6);
		expect(faded[75]).toBeCloseTo(0.5, 6);
		expect(faded[99]).toBeCloseTo(1 / 50, 6);
	});

	it("leaves samples alone when both fades are zero", () => {
		const samples = new Float32Array([0.25, -0.5, 0.75]);

		const faded = applyFade({
			samples: samples,
			sampleRate: 48_000,
			inSeconds: 0,
			outSeconds: 0,
			shape: "s-curve",
		});

		expect(faded).toEqual(samples);
	});

	it("handles fades longer than the clip", () => {
		const faded = applyFade({
			samples: new Float32Array(10).fill(1),
			sampleRate: 1000,
			inSeconds: 1,
			outSeconds: 1,
			shape: "linear",
		});

		expect(faded).toHaveLength(10);
		expect(faded[0]).toBeCloseTo(0, 6);
		expect(faded[5]).toBeCloseTo(1, 6);
		expect(faded[9]).toBeCloseTo(1 / 5, 6);
	});

	it("throws for a sample rate of zero", () => {
		expect(() =>
			applyFade({
				samples: new Float32Array(10),
				sampleRate: 0,
				inSeconds: 0.1,
				outSeconds: 0.1,
				shape: "linear",
			}),
		).toThrow(RangeError);
	});

	it("throws for a sample rate that is not finite", () => {
		expect(() =>
			applyFade({
				samples: new Float32Array(10),
				sampleRate: Number.NaN,
				inSeconds: 0.1,
				outSeconds: 0.1,
				shape: "linear",
			}),
		).toThrow(RangeError);
	});

	it("throws for negative fade lengths", () => {
		expect(() =>
			applyFade({
				samples: new Float32Array(10),
				sampleRate: 1000,
				inSeconds: -0.1,
				outSeconds: 0.1,
				shape: "linear",
			}),
		).toThrow(RangeError);
		expect(() =>
			applyFade({
				samples: new Float32Array(10),
				sampleRate: 1000,
				inSeconds: 0.1,
				outSeconds: -0.1,
				shape: "linear",
			}),
		).toThrow(RangeError);
	});
});
