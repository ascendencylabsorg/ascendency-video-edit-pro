import { describe, expect, it } from "bun:test";
import { BASE_BUCKET, buildPeakPyramid, peaksInRange, pickLevel } from "..";

function squareWave({
	samples,
	halfPeriod = 10,
}: {
	samples: number;
	halfPeriod?: number;
}): Float32Array {
	const data = new Float32Array(samples);
	for (let i = 0; i < samples; i++) {
		data[i] = Math.floor(i / halfPeriod) % 2 === 0 ? 0.5 : -0.5;
	}
	return data;
}

describe("buildPeakPyramid", () => {
	it("builds level 0 buckets and doubles up to a single bucket", () => {
		const pyramid = buildPeakPyramid({
			channels: [squareWave({ samples: 1000 })],
			sampleRate: 48_000,
		});

		expect(pyramid.sampleRate).toBe(48_000);
		expect(pyramid.length).toBe(1000);
		expect(pyramid.levels.map((level) => level.samplesPerBucket)).toEqual([
			256, 512, 1024,
		]);

		const level0 = pyramid.levels[0];
		expect(level0?.min.length).toBe(Math.ceil(1000 / BASE_BUCKET));
		expect(level0?.min.length).toBe(4);
		for (let i = 0; i < 4; i++) {
			expect(level0?.min[i]).toBeCloseTo(-0.5, 6);
			expect(level0?.max[i]).toBeCloseTo(0.5, 6);
			expect(level0?.rms[i]).toBeCloseTo(0.5, 6);
		}

		expect(pyramid.levels[1]?.min.length).toBe(2);
		expect(pyramid.levels[2]?.min.length).toBe(1);
		expect(pyramid.levels.length).toBe(3);
	});

	it("uses only real samples for a partial last bucket", () => {
		const data = new Float32Array(300);
		for (let i = 256; i < 300; i++) data[i] = 0.25;

		const pyramid = buildPeakPyramid({
			channels: [data],
			sampleRate: 48_000,
		});
		const bucket = 1;
		const level0 = pyramid.levels[0];

		expect(level0?.min.length).toBe(2);
		expect(level0?.min[bucket]).toBeCloseTo(0.25, 6);
		expect(level0?.max[bucket]).toBeCloseTo(0.25, 6);
		expect(level0?.rms[bucket]).toBeCloseTo(0.25, 6);
	});

	it("mixes stereo to mono by averaging channels", () => {
		const left = new Float32Array(600).fill(1);
		const right = new Float32Array(600).fill(-1);

		const pyramid = buildPeakPyramid({
			channels: [left, right],
			sampleRate: 44_100,
		});
		for (const level of pyramid.levels) {
			for (let i = 0; i < level.min.length; i++) {
				expect(level.min[i]).toBeCloseTo(0, 6);
				expect(level.max[i]).toBeCloseTo(0, 6);
				expect(level.rms[i]).toBeCloseTo(0, 6);
			}
		}
	});

	it("truncates to the shortest channel", () => {
		const pyramid = buildPeakPyramid({
			channels: [
				new Float32Array(1000).fill(0.1),
				new Float32Array(600).fill(0.1),
			],
			sampleRate: 48_000,
		});

		expect(pyramid.length).toBe(600);
		expect(pyramid.levels[0]?.min.length).toBe(Math.ceil(600 / BASE_BUCKET));
	});

	it("throws on a non-positive sampleRate", () => {
		expect(() =>
			buildPeakPyramid({ channels: [new Float32Array(4)], sampleRate: 0 }),
		).toThrow(RangeError);
		expect(() =>
			buildPeakPyramid({
				channels: [new Float32Array(4)],
				sampleRate: Number.NaN,
			}),
		).toThrow(RangeError);
	});

	it("returns an empty pyramid when there are no channels", () => {
		expect(buildPeakPyramid({ channels: [], sampleRate: 48_000 })).toEqual({
			sampleRate: 48_000,
			length: 0,
			levels: [],
		});
	});

	it("builds a 10-minute 48 kHz mono buffer in under 1500 ms", () => {
		const samples = 10 * 60 * 48_000;
		const data = new Float32Array(samples);
		for (let i = 0; i < samples; i++) data[i] = Math.sin(i * 0.01);

		const started = performance.now();
		const pyramid = buildPeakPyramid({ channels: [data], sampleRate: 48_000 });
		const elapsed = performance.now() - started;

		expect(pyramid.length).toBe(samples);
		expect(pyramid.levels[0]?.min.length).toBe(
			Math.ceil(samples / BASE_BUCKET),
		);
		expect(elapsed).toBeLessThan(1500);
	});
});

describe("pickLevel", () => {
	const pyramid = buildPeakPyramid({
		channels: [squareWave({ samples: 1000 })],
		sampleRate: 48_000,
	});

	it("picks the largest bucket size not exceeding samplesPerPixel", () => {
		expect(pickLevel({ pyramid, samplesPerPixel: 600 })?.samplesPerBucket).toBe(
			512,
		);
	});

	it("falls back to level 0 when zoomed in past it", () => {
		expect(pickLevel({ pyramid, samplesPerPixel: 100 })?.samplesPerBucket).toBe(
			256,
		);
	});

	it("picks the top level for a very wide view", () => {
		expect(pickLevel({ pyramid, samplesPerPixel: 1e9 })?.samplesPerBucket).toBe(
			1024,
		);
	});

	it("returns undefined for an empty pyramid", () => {
		expect(
			pickLevel({
				pyramid: buildPeakPyramid({ channels: [], sampleRate: 48_000 }),
				samplesPerPixel: 600,
			}),
		).toBeUndefined();
	});
});

describe("peaksInRange", () => {
	const data = new Float32Array(1024);
	data[700] = 0.9;
	const level = buildPeakPyramid({ channels: [data], sampleRate: 48_000 })
		.levels[0];

	if (!level) throw new Error("expected a level 0");

	it("finds the peak inside the range", () => {
		const { min, max } = peaksInRange({
			level,
			startSample: 512,
			endSample: 768,
		});
		expect(min).toBeCloseTo(0, 6);
		expect(max).toBeCloseTo(0.9, 6);
	});

	it("returns silence outside the peak", () => {
		expect(peaksInRange({ level, startSample: 0, endSample: 512 })).toEqual({
			min: 0,
			max: 0,
		});
	});

	it("returns zeros for an empty range", () => {
		expect(peaksInRange({ level, startSample: 500, endSample: 500 })).toEqual({
			min: 0,
			max: 0,
		});
	});
});
