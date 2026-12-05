import { describe, expect, it } from "bun:test";
import {
	DEFAULT_TARGET_LUFS,
	type LoudnessMeasurement,
	UNITY_VOLUME_DB,
	planLoudnessNormalization,
	resetVolumeChange,
	resetVolumeChanges,
	trackLoudnessMeasurements,
} from "..";

function measurement({
	trackId = "track-1",
	elementId = "element-1",
	name = "Clip",
	measuredLufs,
}: {
	trackId?: string;
	elementId?: string;
	name?: string;
	measuredLufs: number;
}): LoudnessMeasurement {
	return { trackId, elementId, name, measuredLufs };
}

describe("planLoudnessNormalization", () => {
	it("defaults to -14 LUFS", () => {
		expect(DEFAULT_TARGET_LUFS).toBe(-14);
	});

	it("raises a -20 LUFS clip by 6 dB", () => {
		const { changes, warnings } = planLoudnessNormalization({
			measurements: [measurement({ measuredLufs: -20 })],
		});

		expect(changes).toEqual([
			{
				trackId: "track-1",
				elementId: "element-1",
				volumeDb: 6,
				clamped: false,
			},
		]);
		expect(warnings).toEqual([]);
	});

	it("lowers a -8 LUFS clip by 6 dB", () => {
		const { changes } = planLoudnessNormalization({
			measurements: [measurement({ measuredLufs: -8 })],
		});

		expect(changes[0]?.volumeDb).toBe(-6);
		expect(changes[0]?.clamped).toBe(false);
	});

	it("clamps a very quiet clip to +20 dB and warns", () => {
		const { changes, warnings } = planLoudnessNormalization({
			measurements: [measurement({ measuredLufs: -100, name: "Quiet" })],
		});

		expect(changes[0]?.volumeDb).toBe(20);
		expect(changes[0]?.clamped).toBe(true);
		expect(warnings).toHaveLength(1);
		expect(warnings[0]).toContain("86.0 dB");
		expect(warnings[0]).toContain("set to the limit 20 dB");
	});

	it("clamps a very loud clip to -60 dB and warns", () => {
		const { changes, warnings } = planLoudnessNormalization({
			measurements: [measurement({ measuredLufs: 60, name: "Hot" })],
		});

		expect(changes[0]?.volumeDb).toBe(-60);
		expect(changes[0]?.clamped).toBe(true);
		expect(warnings).toHaveLength(1);
		expect(warnings[0]).toContain("-74.0 dB");
		expect(warnings[0]).toContain("set to the limit -60 dB");
	});

	it("leaves silence unchanged with an exact warning", () => {
		const { changes, warnings } = planLoudnessNormalization({
			measurements: [
				measurement({ measuredLufs: Number.NEGATIVE_INFINITY, name: "Silent" }),
			],
		});

		expect(changes).toEqual([]);
		expect(warnings).toEqual(['"Silent" is silent; volume left unchanged.']);
	});

	it("honours a custom target", () => {
		const { changes } = planLoudnessNormalization({
			measurements: [measurement({ measuredLufs: -20 })],
			targetLufs: -23,
		});

		expect(changes[0]?.volumeDb).toBe(-3);
	});

	it("rounds the volume to two decimals", () => {
		const { changes } = planLoudnessNormalization({
			measurements: [
				measurement({ elementId: "a", measuredLufs: -14.004 }),
				measurement({ elementId: "b", measuredLufs: -20.123 }),
			],
		});

		expect(changes[0]?.volumeDb).toBe(0);
		expect(changes[1]?.volumeDb).toBe(6.12);
	});

	it("throws for a target outside the supported range", () => {
		expect(() =>
			planLoudnessNormalization({ measurements: [], targetLufs: 5 }),
		).toThrow(RangeError);
		expect(() =>
			planLoudnessNormalization({ measurements: [], targetLufs: -71 }),
		).toThrow(RangeError);
	});

	it("throws for a target that is not finite", () => {
		expect(() =>
			planLoudnessNormalization({ measurements: [], targetLufs: Number.NaN }),
		).toThrow(RangeError);
		expect(() =>
			planLoudnessNormalization({
				measurements: [],
				targetLufs: Number.POSITIVE_INFINITY,
			}),
		).toThrow(RangeError);
	});

	it("leaves the input untouched and keeps the input order", () => {
		const measurements = [
			measurement({ elementId: "first", measuredLufs: -20 }),
			measurement({ elementId: "silence", measuredLufs: -100 }),
			measurement({ elementId: "third", measuredLufs: -8 }),
		];
		const copy = structuredClone(measurements);

		const { changes } = planLoudnessNormalization({ measurements });

		expect(measurements).toEqual(copy);
		expect(changes.map((change) => change.elementId)).toEqual([
			"first",
			"silence",
			"third",
		]);
	});
});

describe("resetVolumeChange", () => {
	it("targets unity gain for a single clip", () => {
		expect(resetVolumeChange({ trackId: "t", elementId: "e" })).toEqual({
			trackId: "t",
			elementId: "e",
			volumeDb: 0,
			clamped: false,
		});
	});

	it("uses unity gain as the reset volume", () => {
		expect(UNITY_VOLUME_DB).toBe(0);
	});
});

describe("trackLoudnessMeasurements", () => {
	it("pairs each clip's lufs with the track id", () => {
		expect(
			trackLoudnessMeasurements({
				trackId: "t",
				clips: [
					{ elementId: "a", name: "A", lufs: -20 },
					{ elementId: "b", name: "B", lufs: -12 },
				],
			}),
		).toEqual([
			{ trackId: "t", elementId: "a", name: "A", measuredLufs: -20 },
			{ trackId: "t", elementId: "b", name: "B", measuredLufs: -12 },
		]);
	});

	it("returns no measurements for an empty list", () => {
		expect(trackLoudnessMeasurements({ trackId: "t", clips: [] })).toEqual(
			[],
		);
	});

	it("feeds planLoudnessNormalization for the whole tracked set", () => {
		const measurements = trackLoudnessMeasurements({
			trackId: "t",
			clips: [
				{ elementId: "a", name: "A", lufs: -20 },
				{ elementId: "b", name: "B", lufs: -12 },
			],
		});

		const { changes } = planLoudnessNormalization({
			measurements,
			targetLufs: -14,
		});

		expect(changes).toHaveLength(2);
		expect(changes.map((change) => change.elementId)).toEqual(["a", "b"]);
	});
});

describe("resetVolumeChanges", () => {
	it("resets every listed clip to unity gain", () => {
		expect(
			resetVolumeChanges({ trackId: "t", elementIds: ["a", "b"] }),
		).toEqual([
			{ trackId: "t", elementId: "a", volumeDb: 0, clamped: false },
			{ trackId: "t", elementId: "b", volumeDb: 0, clamped: false },
		]);
	});

	it("returns no changes for an empty list", () => {
		expect(resetVolumeChanges({ trackId: "t", elementIds: [] })).toEqual([]);
	});
});
