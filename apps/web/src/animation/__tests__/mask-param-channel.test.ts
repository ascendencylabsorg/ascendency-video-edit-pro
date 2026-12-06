import { describe, expect, test } from "bun:test";
import { upsertPathKeyframe } from "@/animation/keyframes";
import {
	buildMaskParamPath,
	isMaskParamPath,
	parseMaskParamPath,
	resolveMaskParamsAtTime,
} from "@/animation/mask-param-channel";
import type { ElementAnimations } from "@/animation/types";
import type { Mask } from "@/masks/types";
import { NUMBER_CHANNEL_LAYOUT } from "@/params";
import { mediaTimeFromSeconds } from "@/wasm";

const ticks = ({ seconds }: { seconds: number }) =>
	mediaTimeFromSeconds({ seconds });

function rectangleMask(): Mask {
	return {
		id: "m1",
		type: "rectangle",
		params: {
			feather: 0,
			inverted: false,
			strokeColor: "#ffffff",
			strokeWidth: 0,
			strokeAlign: "center",
			centerX: 0.25,
			centerY: 0,
			width: 0.6,
			height: 0.6,
			rotation: 0,
			scale: 1,
		},
	};
}

function featherKeyframes(): ElementAnimations {
	const propertyPath = buildMaskParamPath({
		maskId: "m1",
		paramKey: "feather",
	});
	const keys = [
		{ atSeconds: 0, value: 0 },
		{ atSeconds: 2, value: 40 },
	];
	const animations = keys.reduce<ElementAnimations | undefined>(
		(previous, key) =>
			upsertPathKeyframe({
				animations: previous,
				propertyPath,
				time: ticks({ seconds: key.atSeconds }),
				value: key.value,
				interpolation: "linear",
				channelLayout: NUMBER_CHANNEL_LAYOUT,
				coerceValue: ({ value }) => value,
			}),
		undefined,
	);
	if (!animations) throw new Error("No feather keyframes stored");
	return animations;
}

describe("mask param channel", () => {
	test("builds, recognises and parses mask param paths", () => {
		const propertyPath = buildMaskParamPath({
			maskId: "m1",
			paramKey: "feather",
		});

		expect(propertyPath).toBe("masks.m1.params.feather");
		expect(parseMaskParamPath({ propertyPath })).toEqual({
			maskId: "m1",
			paramKey: "feather",
		});
		expect(isMaskParamPath("effects.e1.params.blur")).toBe(false);
		expect(parseMaskParamPath({ propertyPath: "transform.scale" })).toBeNull();
	});

	test("resolves animated numbers at the given time and leaves the rest alone", () => {
		const mask = rectangleMask();
		const animations = featherKeyframes();

		const atOneSecond = resolveMaskParamsAtTime({
			mask,
			animations,
			localTime: ticks({ seconds: 1 }),
		});
		expect(atOneSecond.params.feather).toBe(20);
		expect(atOneSecond.params.centerX).toBe(0.25);

		const atStart = resolveMaskParamsAtTime({
			mask,
			animations,
			localTime: ticks({ seconds: 0 }),
		});
		expect(atStart.params.feather).toBe(0);

		const afterEnd = resolveMaskParamsAtTime({
			mask,
			animations,
			localTime: ticks({ seconds: 3 }),
		});
		expect(afterEnd.params.feather).toBe(40);
		expect(mask.params.feather).toBe(0);
	});

	test("returns the same mask object when it has no keyframes", () => {
		const mask = rectangleMask();

		expect(
			resolveMaskParamsAtTime({
				mask,
				animations: undefined,
				localTime: ticks({ seconds: 1 }),
			}),
		).toBe(mask);
	});
});
