import { describe, expect, test } from "bun:test";
import { upsertPathKeyframe } from "@/animation/keyframes";
import { resolveAnimationPathValueAtTime } from "@/animation/resolve";
import type { ElementAnimations } from "@/animation/types";
import { NUMBER_CHANNEL_LAYOUT } from "@/params";
import { getBuiltInElementParams } from "@/params/registry";
import { resolveCropAtTime } from "@/services/renderer/crop-at-time";
import { resolveAnimationTarget } from "@/timeline/animation-targets";
import type { VideoElement } from "@/timeline/types";
import { mediaTimeFromSeconds } from "@/wasm";

const CROP_KEYS = [
	"transform.cropLeft",
	"transform.cropRight",
	"transform.cropTop",
	"transform.cropBottom",
] as const;

const ticks = ({ seconds }: { seconds: number }) =>
	mediaTimeFromSeconds({ seconds });

function videoElement({
	params = {},
}: { params?: VideoElement["params"] } = {}): VideoElement {
	return {
		id: "video_1",
		name: "Clip",
		type: "video",
		mediaId: "media_1",
		startTime: ticks({ seconds: 0 }),
		duration: ticks({ seconds: 2 }),
		trimStart: ticks({ seconds: 0 }),
		trimEnd: ticks({ seconds: 0 }),
		params: { opacity: 1, ...params },
	};
}

/**
 * Numeric crop keys are stored through the plain number channel, so the
 * resolver sees the authored percent rather than the stepped display value.
 */
function numericKeyframes({
	propertyPath,
	keys,
}: {
	propertyPath: string;
	keys: Array<{ atSeconds: number; value: number }>;
}): ElementAnimations {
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
	if (!animations) throw new Error(`No keyframes stored for ${propertyPath}`);
	return animations;
}

/** Keys stored through the element's animation target, i.e. the editing path. */
function keyframed({
	element,
	propertyPath,
	keys,
}: {
	element: VideoElement;
	propertyPath: string;
	keys: Array<{ atSeconds: number; value: number }>;
}): ElementAnimations {
	const target = resolveAnimationTarget({ element, path: propertyPath });
	if (!target) throw new Error(`No animation target for ${propertyPath}`);
	const animations = keys.reduce<ElementAnimations | undefined>(
		(previous, key) =>
			upsertPathKeyframe({
				animations: previous,
				propertyPath,
				time: ticks({ seconds: key.atSeconds }),
				value: key.value,
				interpolation: target.defaultInterpolation,
				channelLayout: target.channelLayout,
				coerceValue: target.coerceValue,
			}),
		undefined,
	);
	if (!animations) throw new Error(`No keyframes stored for ${propertyPath}`);
	return animations;
}

const NO_CROP = { left: 0, right: 0, top: 0, bottom: 0 };

describe("clip crop keyframe targets", () => {
	test("every crop side is an animation target for a video clip", () => {
		const element = videoElement();
		for (const path of CROP_KEYS) {
			expect(resolveAnimationTarget({ element, path })).not.toBeNull();
		}
	});

	test("the four crop params are keyframable", () => {
		const params = getBuiltInElementParams({ type: "video" });
		for (const key of CROP_KEYS) {
			expect(params.find((param) => param.key === key)?.keyframable).toBe(true);
		}
	});
});

describe("resolving crop at a frame time", () => {
	test("cropLeft 0 to 0.4 percent interpolates to 0.2 at half a second", () => {
		const animations = numericKeyframes({
			propertyPath: "transform.cropLeft",
			keys: [
				{ atSeconds: 0, value: 0 },
				{ atSeconds: 1, value: 0.4 },
			],
		});
		const value = resolveAnimationPathValueAtTime({
			animations,
			propertyPath: "transform.cropLeft",
			localTime: ticks({ seconds: 0.5 }),
			fallbackValue: 0,
		});
		expect(value).toBeCloseTo(0.2, 5);
	});

	test("an animated crop reaches the renderer as a fraction", () => {
		const element = videoElement();
		const animations = keyframed({
			element,
			propertyPath: "transform.cropLeft",
			keys: [
				{ atSeconds: 0, value: 0 },
				{ atSeconds: 1, value: 40 },
			],
		});
		const crop = resolveCropAtTime({
			baseCrop: NO_CROP,
			animations,
			localTime: ticks({ seconds: 0.5 }),
		});
		expect(crop.left).toBeCloseTo(0.2, 5);
		expect(crop.right).toBe(0);
	});

	test("without keyframes each crop side keeps its static value", () => {
		const crop = resolveCropAtTime({
			baseCrop: { left: 0.2, right: 0.1, top: 0, bottom: 0.3 },
			animations: undefined,
			localTime: ticks({ seconds: 0.5 }),
		});
		expect(crop).toEqual({
			left: 0.2,
			right: 0.1,
			top: 0,
			bottom: 0.3,
		});
	});
});
