import { describe, expect, test } from "bun:test";
import { gifPlan } from "../gif";

describe("gifPlan", () => {
	test("scales a 1080p four second clip to 480 wide at 12 fps", () => {
		expect(gifPlan({ width: 1920, height: 1080, durationSeconds: 4 })).toEqual({
			width: 480,
			height: 270,
			frameCount: 48,
			fps: 12,
			delayCs: 8,
		});
	});

	test("leaves a small square alone and keeps one second of frames", () => {
		expect(gifPlan({ width: 300, height: 300, durationSeconds: 1 })).toEqual({
			width: 300,
			height: 300,
			frameCount: 12,
			fps: 12,
			delayCs: 8,
		});
	});

	test("rounds a portrait height down to even and caps at fifteen seconds", () => {
		expect(gifPlan({ width: 1080, height: 1920, durationSeconds: 20 })).toEqual(
			{
				width: 480,
				height: 852,
				frameCount: 180,
				fps: 12,
				delayCs: 8,
			},
		);
	});

	test("still makes one frame of an empty timeline", () => {
		expect(
			gifPlan({ width: 1920, height: 1080, durationSeconds: 0 }).frameCount,
		).toBe(1);
	});
});
