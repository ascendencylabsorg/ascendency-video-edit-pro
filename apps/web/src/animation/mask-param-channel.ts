import type { ElementAnimations, MaskParamPath } from "@/animation/types";
import type { Mask } from "@/masks/types";
import type { ParamValues } from "@/params";
import { removeElementKeyframe } from "./keyframes";
import { resolveAnimationPathValueAtTime } from "./resolve";

export const MASK_PARAM_PATH_PREFIX = "masks.";
export const MASK_PARAM_PATH_SUFFIX = ".params.";

export function buildMaskParamPath({
	maskId,
	paramKey,
}: {
	maskId: string;
	paramKey: string;
}): MaskParamPath {
	return `${MASK_PARAM_PATH_PREFIX}${maskId}${MASK_PARAM_PATH_SUFFIX}${paramKey}`;
}

export function isMaskParamPath(
	propertyPath: string,
): propertyPath is MaskParamPath {
	return (
		propertyPath.startsWith(MASK_PARAM_PATH_PREFIX) &&
		propertyPath.includes(MASK_PARAM_PATH_SUFFIX)
	);
}

export function parseMaskParamPath({
	propertyPath,
}: {
	propertyPath: string;
}): { maskId: string; paramKey: string } | null {
	if (!isMaskParamPath(propertyPath)) {
		return null;
	}

	const withoutPrefix = propertyPath.slice(MASK_PARAM_PATH_PREFIX.length);
	const separatorIndex = withoutPrefix.indexOf(MASK_PARAM_PATH_SUFFIX);
	if (separatorIndex <= 0) {
		return null;
	}

	const maskId = withoutPrefix.slice(0, separatorIndex);
	const paramKey = withoutPrefix.slice(
		separatorIndex + MASK_PARAM_PATH_SUFFIX.length,
	);
	if (!maskId || !paramKey) {
		return null;
	}

	return { maskId, paramKey };
}

function withResolvedParams({
	mask,
	params,
}: {
	mask: Mask;
	params: ParamValues;
}): Mask {
	switch (mask.type) {
		case "split":
			return { ...mask, params: { ...mask.params, ...params } };
		case "cinematic-bars":
			return { ...mask, params: { ...mask.params, ...params } };
		case "rectangle":
			return { ...mask, params: { ...mask.params, ...params } };
		case "ellipse":
			return { ...mask, params: { ...mask.params, ...params } };
		case "heart":
			return { ...mask, params: { ...mask.params, ...params } };
		case "diamond":
			return { ...mask, params: { ...mask.params, ...params } };
		case "star":
			return { ...mask, params: { ...mask.params, ...params } };
		case "text":
			return { ...mask, params: { ...mask.params, ...params } };
		case "freeform":
			return { ...mask, params: { ...mask.params, ...params } };
	}
}

export function resolveMaskParamsAtTime({
	mask,
	animations,
	localTime,
}: {
	mask: Mask;
	animations: ElementAnimations | undefined;
	localTime: number;
}): Mask {
	const safeLocalTime = Math.max(0, localTime);
	const resolved: ParamValues = {};
	let hasAnimatedParam = false;

	for (const [paramKey, staticValue] of Object.entries(mask.params)) {
		if (typeof staticValue !== "number") {
			continue;
		}

		const path = buildMaskParamPath({ maskId: mask.id, paramKey });
		if (!animations?.[path]) {
			continue;
		}

		resolved[paramKey] = resolveAnimationPathValueAtTime({
			animations,
			propertyPath: path,
			localTime: safeLocalTime,
			fallbackValue: staticValue,
		});
		hasAnimatedParam = true;
	}

	if (!hasAnimatedParam) {
		return mask;
	}

	return withResolvedParams({ mask, params: resolved });
}

export function removeMaskParamKeyframe({
	animations,
	maskId,
	paramKey,
	keyframeId,
}: {
	animations: ElementAnimations | undefined;
	maskId: string;
	paramKey: string;
	keyframeId: string;
}): ElementAnimations | undefined {
	return removeElementKeyframe({
		animations,
		propertyPath: buildMaskParamPath({ maskId, paramKey }),
		keyframeId,
	});
}
