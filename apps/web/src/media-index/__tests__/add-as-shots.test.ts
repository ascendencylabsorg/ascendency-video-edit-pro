import { describe, expect, test } from "bun:test";
import { canAddAsShots, shotSummary } from "../add-as-shots";

describe("canAddAsShots", () => {
	test("rejects an image", () => {
		const result = canAddAsShots({ type: "image", durationSeconds: 12 });

		expect(result).toEqual({
			ok: false,
			reason: "Shot split works on videos only.",
		});
	});

	test("accepts a ten minute video", () => {
		const result = canAddAsShots({ type: "video", durationSeconds: 600 });

		expect(result).toEqual({ ok: true });
	});

	test("rejects a video one second past ten minutes", () => {
		const result = canAddAsShots({ type: "video", durationSeconds: 601 });

		expect(result).toEqual({
			ok: false,
			reason: "Shot split works on videos up to 10 minutes.",
		});
	});

	test("reports an unknown length when the duration is NaN", () => {
		const result = canAddAsShots({
			type: "video",
			durationSeconds: Number.NaN,
		});

		expect(result).toEqual({ ok: false, reason: "Video length unknown." });
	});
});

describe("shotSummary", () => {
	test("says the clip was added whole when nothing was cut", () => {
		expect(shotSummary({ cutCount: 0 })).toBe(
			"No shot changes found; added as one clip.",
		);
	});

	test("counts both shots for a single cut", () => {
		expect(shotSummary({ cutCount: 1 })).toBe("Split into 2 shots.");
	});

	test("counts every piece for five cuts", () => {
		expect(shotSummary({ cutCount: 5 })).toBe("Split into 6 shots.");
	});
});
