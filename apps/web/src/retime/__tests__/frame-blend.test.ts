import { describe, expect, test } from "bun:test";
import { elementParamRegistry } from "@/params/registry";
import { blendPlan, shouldBlendFrames } from "@/retime/frame-blend";

describe("frame blend plan", () => {
	test("splits a slowed source time between the two frames around it", () => {
		const plan = blendPlan({ sourceSeconds: 1.0125, fps: 40, rate: 0.5 });

		expect(plan).not.toBeNull();
		expect(plan?.a).toBeCloseTo(1, 6);
		expect(plan?.b).toBeCloseTo(1.025, 6);
		expect(plan?.weight).toBeCloseTo(0.5, 6);
	});

	test("weights by how far the time sits past the earlier frame", () => {
		const plan = blendPlan({ sourceSeconds: 0.31, fps: 10, rate: 0.25 });

		expect(plan).not.toBeNull();
		expect(plan?.a).toBeCloseTo(0.3, 6);
		expect(plan?.b).toBeCloseTo(0.4, 6);
		expect(plan?.weight).toBeCloseTo(0.1, 6);
	});

	test("does not blend when the time lands on a frame", () => {
		expect(blendPlan({ sourceSeconds: 2, fps: 25, rate: 0.5 })).toBeNull();
	});

	test("does not blend at 1x or faster, or without a frame rate", () => {
		expect(blendPlan({ sourceSeconds: 1.0125, fps: 40, rate: 1 })).toBeNull();
		expect(blendPlan({ sourceSeconds: 1.0125, fps: 40, rate: 2 })).toBeNull();
		expect(blendPlan({ sourceSeconds: 1.0125, fps: 0, rate: 0.5 })).toBeNull();
	});
});

describe("shouldBlendFrames", () => {
	test("needs the switch and a slowed-down clip", () => {
		expect(shouldBlendFrames({ params: { frameBlend: true }, rate: 0.5 })).toBe(
			true,
		);
		expect(shouldBlendFrames({ params: { frameBlend: true }, rate: 1 })).toBe(
			false,
		);
		expect(shouldBlendFrames({ params: {}, rate: 0.5 })).toBe(false);
	});
});

describe("frame blend param registry", () => {
	test("is a boolean on video clips only, off by default", () => {
		const videoBlend = elementParamRegistry
			.get("video")
			.find((param) => param.key === "frameBlend");

		expect(videoBlend).toBeDefined();
		expect(videoBlend?.label).toBe("Smooth slow motion");
		expect(videoBlend?.type).toBe("boolean");
		expect(videoBlend?.default).toBe(false);
		expect(videoBlend?.keyframable).toBe(false);

		const textBlend = elementParamRegistry
			.get("text")
			.find((param) => param.key === "frameBlend");
		expect(textBlend).toBeUndefined();
	});
});
