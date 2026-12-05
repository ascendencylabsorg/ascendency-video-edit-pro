import { describe, expect, test } from "bun:test";
import { MAX_RETIME_RATE, clampRetimeRate } from "@/retime/rate";

describe("retime rate limits", () => {
	test("goes up to 100x like CapCut", () => {
		expect(MAX_RETIME_RATE).toBe(100);
		expect(clampRetimeRate({ rate: 100 })).toBe(100);
		expect(clampRetimeRate({ rate: 37.5 })).toBe(37.5);
		expect(clampRetimeRate({ rate: 150 })).toBe(100);
	});

	test("keeps the 0.01x floor and the 1x fallback", () => {
		expect(clampRetimeRate({ rate: 0.005 })).toBe(0.01);
		expect(clampRetimeRate({ rate: Number.NaN })).toBe(1);
		expect(clampRetimeRate({ rate: 0 })).toBe(1);
	});
});
