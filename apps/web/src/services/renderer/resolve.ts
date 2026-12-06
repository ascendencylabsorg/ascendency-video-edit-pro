import { loadFonts } from "@/fonts/google-fonts";
import { mediaTimeToSeconds, roundMediaTime } from "@/wasm";
import { getElementLocalTime } from "@/animation";
import { resolveEffectParamsAtTime } from "@/animation/effect-param-channel";
import { resolveMaskParamsAtTime } from "@/animation/mask-param-channel";
import { buildGaussianBlurPasses, intensityToSigma } from "@/effects/definitions/blur";
import { effectsRegistry, resolveEffectPasses } from "@/effects";
import type { Effect, EffectPass } from "@/effects/types";
import {
	blendPlan,
	getEffectiveRateAt,
	getSourceTimeAtClipTime,
	shouldBlendFrames,
} from "@/retime";
import { DEFAULT_GRAPHIC_SOURCE_SIZE, resolveGraphicElementParamsAtTime } from "@/graphics";
import {
	buildTextBackgroundFromElement,
	getTextMeasurementContext,
	measureTextElement,
} from "@/text/measure-element";
import { resolveTextAppearanceAtTime } from "@/text/appearance";
import { resolveColorAtTime, resolveOpacityAtTime } from "@/animation/values";
import { resolveTransformAtTime } from "@/rendering/animation-values";
import { resolveCropAtTime } from "./crop-at-time";
import { videoCache } from "@/services/video-cache/service";
import type { DecodedFrame } from "@/services/video-cache/service";
import { blendFrames } from "./frame-blend-canvas";
import { findActiveTransition, sourceTimeAt } from "@/transitions/render-plan";
import type { CanvasRenderer } from "./canvas-renderer";
import type { AnyBaseNode } from "./nodes/base-node";
import {
	BlurBackgroundNode,
	type BackdropSource,
	type ResolvedBlurBackgroundNodeState,
} from "./nodes/blur-background-node";
import {
	EffectLayerNode,
	type ResolvedEffectLayerNodeState,
} from "./nodes/effect-layer-node";
import { GraphicNode, type ResolvedGraphicNodeState } from "./nodes/graphic-node";
import { ImageNode, loadImageSource } from "./nodes/image-node";
import { MainTrackNode } from "./nodes/main-track-node";
import { StickerNode, loadStickerSource } from "./nodes/sticker-node";
import { TextNode, type ResolvedTextNodeState } from "./nodes/text-node";
import { VideoNode } from "./nodes/video-node";
import { BACKGROUND_EFFECT_TYPE, resolveBackgroundParameters } from "@/effects/definitions/background";
import { RELIGHT_EFFECT_TYPE, resolveRelightParameters } from "@/effects/definitions/relight";
import { renderBackgroundStage } from "./background-stage";
import { renderRelightStage } from "./relight-stage";
import type {
	ResolvedVisualNodeState,
	ResolvedVisualSourceNodeState,
	VisualNodeParams,
} from "./nodes/visual-node";

type ResolveContext = {
	renderer: CanvasRenderer;
	time: number;
};

export async function resolveRenderTree({
	node,
	renderer,
	time,
}: {
	node: AnyBaseNode;
	renderer: CanvasRenderer;
	time: number;
}): Promise<void> {
	await resolveNode({
		node,
		context: {
			renderer,
			time,
		},
	});
}

async function resolveNode({
	node,
	context,
}: {
	node: AnyBaseNode;
	context: ResolveContext;
}): Promise<void> {
	if (node instanceof VideoNode) {
		node.resolved = await resolveVideoNode({ node, context });
	} else if (node instanceof ImageNode) {
		node.resolved = await resolveImageNode({ node, context });
	} else if (node instanceof StickerNode) {
		node.resolved = await resolveStickerNode({ node, context });
	} else if (node instanceof GraphicNode) {
		node.resolved = resolveGraphicNode({ node, context });
	} else if (node instanceof TextNode) {
		if (typeof document !== "undefined" && typeof node.params.params.fontFamily === "string") {
			await loadFonts({ families: [node.params.params.fontFamily] });
		}
		node.resolved = resolveTextNode({ node, context });
	} else if (node instanceof BlurBackgroundNode) {
		node.resolved = await resolveBlurBackgroundNode({ node, context });
	} else if (node instanceof MainTrackNode) {
		node.resolved = findActiveTransition(node.params.elements, context.time);
	} else if (node instanceof EffectLayerNode) {
		node.resolved = resolveEffectLayerNode({ node, context });
	}

	await Promise.all(
		node.children.map((child) => resolveNode({ node: child, context })),
	);
}

/**
 * A node renders inside its own span, widened when a transition keeps it on
 * screen past either edge. Without `activeStart`/`activeEnd` this is exactly
 * the old `0 <= clipTime < duration` test.
 */
function isNodeActive({
	params,
	time,
}: {
	params: VisualNodeParams;
	time: number;
}): boolean {
	const activeStart = params.activeStart ?? params.timeOffset;
	const activeEnd = params.activeEnd ?? params.timeOffset + params.duration;
	return time >= activeStart && time < activeEnd;
}

function resolveEffectPassGroups({
	effects,
	animations,
	localTime,
	width,
	height,
}: {
	effects: Effect[] | undefined;
	animations: VisualNodeParams["animations"];
	localTime: number;
	width: number;
	height: number;
}): EffectPass[][] {
	return (effects ?? [])
		// The background and relight effects are applied on the decoded frame before the compositor
		// (renderBackgroundStage / renderRelightStage); they have no shader passes, and handing one to the
		// compositor failed every frame ("At least one effect pass is required").
		.filter(
			(effect) =>
				effect.enabled &&
				effect.type !== BACKGROUND_EFFECT_TYPE &&
				effect.type !== RELIGHT_EFFECT_TYPE,
		)
		.map((effect) => {
			const resolvedParams = resolveEffectParamsAtTime({
				effectId: effect.id,
				params: effect.params,
				animations,
				localTime,
			});
			const definition = effectsRegistry.get(effect.type);
			return resolveEffectPasses({
				definition,
				effectParams: resolvedParams,
				width,
				height,
			});
		});
}

function resolveVisualState({
	params,
	context,
	sourceWidth,
	sourceHeight,
}: {
	params: VisualNodeParams;
	context: ResolveContext;
	sourceWidth: number;
	sourceHeight: number;
}): ResolvedVisualNodeState | null {
	if (!isNodeActive({ params, time: context.time })) {
		return null;
	}

	// A transition can keep this node on screen past its own span; clamping the
	// time keeps animations holding their first/last value out there.
	const localTime = getElementLocalTime({
		timelineTime: Math.min(
			Math.max(context.time, params.timeOffset),
			params.timeOffset + params.duration - 1,
		),
		elementStartTime: params.timeOffset,
		elementDuration: params.duration,
	});
	const transform = resolveTransformAtTime({
		baseTransform: params.transform,
		animations: params.animations,
		localTime,
	});
	const crop = resolveCropAtTime({
		baseCrop: transform.crop,
		animations: params.animations,
		localTime,
	});
	const opacity = resolveOpacityAtTime({
		baseOpacity: params.opacity,
		animations: params.animations,
		localTime,
	});
	const containScale = Math.min(
		context.renderer.width / sourceWidth,
		context.renderer.height / sourceHeight,
	);
	const effectWidth = Math.round(
		Math.abs(sourceWidth * containScale * transform.scaleX),
	);
	const effectHeight = Math.round(
		Math.abs(sourceHeight * containScale * transform.scaleY),
	);
	// Masks reach the frame descriptor through the node params, so their animated
	// numbers are resolved here, at the same local time the effect params use.
	// A mask without keyframes comes back as the same object, which leaves the
	// node's own array untouched.
	const masks = params.masks;
	if (masks && masks.length > 0) {
		const resolvedMasks = masks.map((mask) =>
			resolveMaskParamsAtTime({
				mask,
				animations: params.animations,
				localTime,
			}),
		);
		if (resolvedMasks.some((mask, index) => mask !== masks[index])) {
			params.masks = resolvedMasks;
		}
	}

	return {
		localTime,
		transform: { ...transform, crop },
		opacity,
		effectPasses: resolveEffectPassGroups({
			effects: params.effects,
			animations: params.animations,
			localTime,
			width: effectWidth,
			height: effectHeight,
		}),
	};
}

/**
 * One decoded frame for the wanted source time, or - with "Smooth slow motion"
 * on a slowed-down clip - the blend of the two frames that time sits between.
 * A missing blend frame falls straight back to the single-frame path.
 */
async function getVideoFrame({
	node,
	sourceTime,
	rate,
}: {
	node: VideoNode;
	sourceTime: number;
	rate: number;
}): Promise<DecodedFrame | null> {
	const media = {
		mediaId: node.params.mediaId,
		file: node.params.file,
	};
	const plan = shouldBlendFrames({ params: node.params, rate })
		? blendPlan({
				sourceSeconds: sourceTime,
				fps: node.params.fps ?? 0,
				rate,
			})
		: null;

	if (plan) {
		const first = await videoCache.getFrameAt({ ...media, time: plan.a });
		const second = first
			? await videoCache.getFrameAt({ ...media, time: plan.b })
			: null;
		if (first && second) {
			return {
				canvas: blendFrames({
					a: first.canvas,
					b: second.canvas,
					weight: plan.weight,
					width: first.canvas.width,
					height: first.canvas.height,
				}),
				timestamp: first.timestamp,
				duration: second.timestamp - first.timestamp,
				contentVersion: second.contentVersion,
			};
		}
	}

	return videoCache.getFrameAt({ ...media, time: sourceTime });
}

async function resolveVideoNode({
	node,
	context,
}: {
	node: VideoNode;
	context: ResolveContext;
}): Promise<ResolvedVisualSourceNodeState | null> {
	if (!isNodeActive({ params: node.params, time: context.time })) {
		return null;
	}

	const clipTime = context.time - node.params.timeOffset;
	const sourceTimeTicks = sourceTimeAt({
		clipTime,
		trimStart: node.params.trimStart,
		sourceDuration: node.params.sourceDuration,
		retimeSourceTime: (value) =>
			getSourceTimeAtClipTime({ clipTime: value, retime: node.params.retime }),
	});
	const sourceTime = mediaTimeToSeconds({
		time: roundMediaTime({ time: sourceTimeTicks }),
	});
	const frame = await getVideoFrame({
		node,
		sourceTime,
		rate: getEffectiveRateAt({ clipTime, retime: node.params.retime }),
	});
	if (!frame) {
		return null;
	}

	const visualState = resolveVisualState({
		params: node.params,
		context,
		sourceWidth: frame.canvas.width,
		sourceHeight: frame.canvas.height,
	});
	if (!visualState) {
		return null;
	}

	let source = frame.canvas;
	for (const effect of node.params.effects ?? []) {
		if (!effect.enabled || effect.type !== BACKGROUND_EFFECT_TYPE) continue;
		const params = resolveBackgroundParameters(resolveEffectParamsAtTime({
			effectId: effect.id,
			params: effect.params,
			animations: node.params.animations,
			localTime: visualState.localTime,
		}));
		if (Object.values(params).every((value) => value === 0)) continue;
		source = await renderBackgroundStage({
			source,
			file: node.params.file,
			frameTime: frame.timestamp,
			params: { ...params },
		});
	}

	// Relight runs in the same pre-compositor stage, reusing the mask the background stage just cached.
	for (const effect of node.params.effects ?? []) {
		if (!effect.enabled || effect.type !== RELIGHT_EFFECT_TYPE) continue;
		const params = resolveRelightParameters({
			params: resolveEffectParamsAtTime({
				effectId: effect.id,
				params: effect.params,
				animations: node.params.animations,
				localTime: visualState.localTime,
			}),
		});
		if (params.strength === 0 && params.ambient === 0) continue;
		source = await renderRelightStage({
			source,
			file: node.params.file,
			frameTime: frame.timestamp,
			params: { ...params },
		});
	}

	return {
		...visualState,
		source,
		contentVersion: frame.contentVersion,
		sourceWidth: frame.canvas.width,
		sourceHeight: frame.canvas.height,
	};
}

async function resolveImageNode({
	node,
	context,
}: {
	node: ImageNode;
	context: ResolveContext;
}): Promise<ResolvedVisualSourceNodeState | null> {
	if (!isNodeActive({ params: node.params, time: context.time })) {
		return null;
	}

	const source = await loadImageSource({
		url: node.params.url,
		maxSourceSize: node.params.maxSourceSize,
	});
	const visualState = resolveVisualState({
		params: node.params,
		context,
		sourceWidth: source.width,
		sourceHeight: source.height,
	});
	if (!visualState) {
		return null;
	}

	return {
		...visualState,
		source: source.source,
		sourceWidth: source.width,
		sourceHeight: source.height,
	};
}

async function resolveStickerNode({
	node,
	context,
}: {
	node: StickerNode;
	context: ResolveContext;
}): Promise<ResolvedVisualSourceNodeState | null> {
	const source = await loadStickerSource({ stickerId: node.params.stickerId });
	const sourceWidth = node.params.intrinsicWidth ?? source.width;
	const sourceHeight = node.params.intrinsicHeight ?? source.height;
	const visualState = resolveVisualState({
		params: node.params,
		context,
		sourceWidth,
		sourceHeight,
	});
	if (!visualState) {
		return null;
	}

	return {
		...visualState,
		source: source.source,
		sourceWidth,
		sourceHeight,
	};
}

function resolveGraphicNode({
	node,
	context,
}: {
	node: GraphicNode;
	context: ResolveContext;
}): ResolvedGraphicNodeState | null {
	const visualState = resolveVisualState({
		params: node.params,
		context,
		sourceWidth: DEFAULT_GRAPHIC_SOURCE_SIZE,
		sourceHeight: DEFAULT_GRAPHIC_SOURCE_SIZE,
	});
	if (!visualState) {
		return null;
	}

	return {
		...visualState,
		resolvedParams: resolveGraphicElementParamsAtTime({
			element: node.params,
			localTime: visualState.localTime,
		}),
	};
}

function resolveTextNode({
	node,
	context,
}: {
	node: TextNode;
	context: ResolveContext;
}): ResolvedTextNodeState | null {
	if (
		context.time < node.params.startTime ||
		context.time >= node.params.startTime + node.params.duration
	) {
		return null;
	}

	const localTime = getElementLocalTime({
		timelineTime: context.time,
		elementStartTime: node.params.startTime,
		elementDuration: node.params.duration,
	});
	const background = buildTextBackgroundFromElement({ element: node.params });

	return {
		transform: resolveTransformAtTime({
			baseTransform: node.params.transform,
			animations: node.params.animations,
			localTime,
		}),
		opacity: resolveOpacityAtTime({
			baseOpacity: node.params.opacity,
			animations: node.params.animations,
			localTime,
		}),
		textColor: resolveColorAtTime({
			baseColor:
				typeof node.params.params.color === "string"
					? node.params.params.color
					: "#ffffff",
			animations: node.params.animations,
			propertyPath: "color",
			localTime,
		}),
		backgroundColor: resolveColorAtTime({
			baseColor: background.color,
			animations: node.params.animations,
			propertyPath: "background.color",
			localTime,
		}),
		effectPasses: resolveEffectPassGroups({
			effects: node.params.effects,
			animations: node.params.animations,
			localTime,
			width: context.renderer.width,
			height: context.renderer.height,
		}),
		appearance: resolveTextAppearanceAtTime({
			params: node.params.params,
			animations: node.params.animations,
			localTime,
		}),
		measuredText: measureTextElement({
			element: node.params,
			canvasHeight: node.params.canvasHeight,
			localTime,
			ctx: getTextMeasurementContext(),
		}),
	};
}

async function resolveBlurBackgroundNode({
	node,
	context,
}: {
	node: BlurBackgroundNode;
	context: ResolveContext;
}): Promise<ResolvedBlurBackgroundNodeState | null> {
	const clipTime = context.time - node.params.timeOffset;
	if (clipTime < 0 || clipTime >= node.params.duration) {
		return null;
	}

	const backdropSource = await resolveBackdropSource({ node, clipTime });
	if (!backdropSource) {
		return null;
	}

	return {
		backdropSource,
		passes: buildGaussianBlurPasses({
			sigmaX: intensityToSigma({
				intensity: node.params.blurIntensity,
				resolution: context.renderer.width,
				reference: 1920,
			}),
			sigmaY: intensityToSigma({
				intensity: node.params.blurIntensity,
				resolution: context.renderer.height,
				reference: 1080,
			}),
		}),
	};
}

async function resolveBackdropSource({
	node,
	clipTime,
}: {
	node: BlurBackgroundNode;
	clipTime: number;
}): Promise<BackdropSource | null> {
	if (node.params.mediaType === "video") {
		const sourceTimeTicks =
			node.params.trimStart +
			getSourceTimeAtClipTime({
				clipTime,
				retime: node.params.retime,
			});
		const frame = await videoCache.getFrameAt({
			mediaId: node.params.mediaId,
			file: node.params.file,
			time: mediaTimeToSeconds({ time: roundMediaTime({ time: sourceTimeTicks }) }),
		});
		if (!frame) {
			return null;
		}

		return {
			source: frame.canvas,
			contentVersion: frame.contentVersion,
			width: frame.canvas.width,
			height: frame.canvas.height,
		};
	}

	const source = await loadImageSource({ url: node.params.url });
	return {
		source: source.source,
		width: source.width,
		height: source.height,
	};
}

function resolveEffectLayerNode({
	node,
	context,
}: {
	node: EffectLayerNode;
	context: ResolveContext;
}): ResolvedEffectLayerNodeState | null {
	const time = context.time;
	if (
		time < node.params.timeOffset - 1e-6 ||
		time >= node.params.timeOffset + node.params.duration + 1e-6
	) {
		return null;
	}

	const definition = effectsRegistry.get(node.params.effectType);
	const passes = resolveEffectPasses({
		definition,
		effectParams: node.params.effectParams,
		width: context.renderer.width,
		height: context.renderer.height,
	});
	if (passes.length === 0) {
		return null;
	}

	return {
		passes,
	};
}
