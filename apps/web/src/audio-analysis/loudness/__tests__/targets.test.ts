import { describe, expect, it } from "bun:test";
import {
	LOUDNESS_TARGETS,
	describeChange,
	formatLufs,
} from "@/audio-analysis/loudness/targets";

describe("LOUDNESS_TARGETS", () => {
	it("lists the three presets with their LUFS", () => {
		expect(
			LOUDNESS_TARGETS.map(({ id, lufs }) => ({ id, lufs })),
		).toEqual([
			{ id: "social", lufs: -14 },
			{ id: "podcast", lufs: -16 },
			{ id: "broadcast", lufs: -23 },
		]);
	});
});

describe("formatLufs", () => {
	it("rounds to one decimal place", () => {
		expect(formatLufs({ lufs: -14.04 })).toBe("-14.0 LUFS");
	});

	it("reads silence", () => {
		expect(formatLufs({ lufs: Number.NEGATIVE_INFINITY })).toBe("Silent");
	});
});

describe("describeChange", () => {
	it("marks a boost with a plus sign", () => {
		expect(
			describeChange({ measuredLufs: -20, volumeDb: 6, clamped: false }),
		).toBe("Measured -20.0 LUFS. Volume set to +6.0 dB.");
	});

	it("keeps the minus sign on a cut", () => {
		expect(
			describeChange({ measuredLufs: -8, volumeDb: -6, clamped: false }),
		).toBe("Measured -8.0 LUFS. Volume set to -6.0 dB.");
	});

	it("notes when the limit was reached", () => {
		expect(
			describeChange({ measuredLufs: -100, volumeDb: 20, clamped: true }),
		).toBe("Measured -100.0 LUFS. Volume set to +20.0 dB (limit reached).");
	});
});
