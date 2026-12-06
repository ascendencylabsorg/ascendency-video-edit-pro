import type { ElementAnimations } from "@/animation/types";
import { resolveAnimationPathValueAtTime } from "@/animation";
import { type CropFractions, normaliseCrop } from "@/rendering";

const NO_CROP: CropFractions = { left: 0, right: 0, top: 0, bottom: 0 };

/**
 * Crop params are edited as percentages while the transform carries fractions,
 * so each side resolves in percent and is normalised back. Resolving them
 * through the same helper as scale and opacity keeps crop keyframes moving
 * with the frame time.
 */
export function resolveCropAtTime({
	baseCrop,
	animations,
	localTime,
}: {
	baseCrop: CropFractions | undefined;
	animations: ElementAnimations | undefined;
	localTime: number;
}): CropFractions {
	const crop = baseCrop ?? NO_CROP;
	const safeLocalTime = Math.max(0, localTime);
	const side = ({
		propertyPath,
		fallback,
	}: {
		propertyPath:
			| "transform.cropLeft"
			| "transform.cropRight"
			| "transform.cropTop"
			| "transform.cropBottom";
		fallback: number;
	}) =>
		resolveAnimationPathValueAtTime({
			animations,
			propertyPath,
			localTime: safeLocalTime,
			fallbackValue: fallback,
		});

	return normaliseCrop({
		left: side({
			propertyPath: "transform.cropLeft",
			fallback: crop.left * 100,
		}),
		right: side({
			propertyPath: "transform.cropRight",
			fallback: crop.right * 100,
		}),
		top: side({ propertyPath: "transform.cropTop", fallback: crop.top * 100 }),
		bottom: side({
			propertyPath: "transform.cropBottom",
			fallback: crop.bottom * 100,
		}),
	});
}
