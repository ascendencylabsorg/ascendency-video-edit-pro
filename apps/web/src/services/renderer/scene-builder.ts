import type {
	SceneTracks,
	TimelineElement,
	TimelineTrack,
	VideoTrack,
} from "@/timeline";
import type { MediaAsset } from "@/media/types";
import { activityRanges, type MainClip } from "@/transitions/render-plan";
import { RootNode } from "./nodes/root-node";
import { MainTrackNode } from "./nodes/main-track-node";
import { VideoNode } from "./nodes/video-node";
import { ImageNode } from "./nodes/image-node";
import { TextNode } from "./nodes/text-node";
import { StickerNode } from "./nodes/sticker-node";
import { GraphicNode } from "./nodes/graphic-node";
import { ColorNode } from "./nodes/color-node";
import { BlurBackgroundNode } from "./nodes/blur-background-node";
import { EffectLayerNode } from "./nodes/effect-layer-node";
import type { AnyBaseNode } from "./nodes/base-node";
import type { TBackground, TCanvasSize } from "@/project/types";
import { DEFAULT_BACKGROUND_BLUR_INTENSITY } from "@/background/blur";
import { tracksWithoutEffects } from "./compare";
import {
	buildTransformFromParams,
	readBlendModeFromParams,
	readOpacityFromParams,
} from "@/rendering";

const PREVIEW_MAX_IMAGE_SIZE = 2048;

function getVisibleSortedElements({ track }: { track: TimelineTrack }) {
	return track.elements
		.filter((element) => !("hidden" in element && element.hidden))
		.slice()
		.sort((a, b) => {
			if (a.startTime !== b.startTime) return a.startTime - b.startTime;
			return a.id.localeCompare(b.id);
		});
}

/** Transition-widened span a main-track clip renders across. */
type MainClipActivity = { activeStart: number; activeEnd: number };

function buildElementNode({
	element,
	mediaMap,
	canvasSize,
	isPreview,
	activity,
}: {
	element: TimelineElement;
	mediaMap: Map<string, MediaAsset>;
	canvasSize: TCanvasSize;
	isPreview?: boolean;
	activity?: MainClipActivity;
}): AnyBaseNode | null {
	if (element.type === "effect") {
		return new EffectLayerNode({
			effectType: element.effectType,
			effectParams: element.params,
			timeOffset: element.startTime,
			duration: element.duration,
		});
	}

	if (element.type === "video" || element.type === "image") {
		const mediaAsset = mediaMap.get(element.mediaId);
		if (!mediaAsset?.file || !mediaAsset?.url) {
			return null;
		}

		if (element.type === "video" && mediaAsset.type === "video") {
			return new VideoNode({
				mediaId: mediaAsset.id,
				url: mediaAsset.url,
				file: mediaAsset.file,
				duration: element.duration,
				timeOffset: element.startTime,
				trimStart: element.trimStart,
				trimEnd: element.trimEnd,
				retime: element.retime,
				frameBlend: element.params.frameBlend === true,
				fps: mediaAsset.fps ?? 0,
				transform: buildTransformFromParams({ params: element.params }),
				animations: element.animations,
				opacity: readOpacityFromParams({ params: element.params }),
				blendMode: readBlendModeFromParams({ params: element.params }),
				effects: element.effects ?? [],
				masks: element.masks ?? [],
				...(activity && {
					activeStart: activity.activeStart,
					activeEnd: activity.activeEnd,
					sourceDuration: element.sourceDuration,
				}),
			});
		}
		if (element.type === "image" && mediaAsset.type === "image") {
			return new ImageNode({
				url: mediaAsset.url,
				duration: element.duration,
				timeOffset: element.startTime,
				trimStart: element.trimStart,
				trimEnd: element.trimEnd,
				transform: buildTransformFromParams({ params: element.params }),
				animations: element.animations,
				opacity: readOpacityFromParams({ params: element.params }),
				blendMode: readBlendModeFromParams({ params: element.params }),
				effects: element.effects ?? [],
				masks: element.masks ?? [],
				...(isPreview && {
					maxSourceSize: PREVIEW_MAX_IMAGE_SIZE,
				}),
				...(activity && {
					activeStart: activity.activeStart,
					activeEnd: activity.activeEnd,
					sourceDuration: element.sourceDuration,
				}),
			});
		}

		return null;
	}

	if (element.type === "text") {
		return new TextNode({
			...element,
			transform: buildTransformFromParams({ params: element.params }),
			opacity: readOpacityFromParams({ params: element.params }),
			blendMode: readBlendModeFromParams({ params: element.params }),
			canvasCenter: { x: canvasSize.width / 2, y: canvasSize.height / 2 },
			canvasHeight: canvasSize.height,
			textBaseline: "middle",
			effects: element.effects ?? [],
		});
	}

	if (element.type === "sticker") {
		return new StickerNode({
			stickerId: element.stickerId,
			intrinsicWidth: element.intrinsicWidth,
			intrinsicHeight: element.intrinsicHeight,
			duration: element.duration,
			timeOffset: element.startTime,
			trimStart: element.trimStart,
			trimEnd: element.trimEnd,
			transform: buildTransformFromParams({ params: element.params }),
			animations: element.animations,
			opacity: readOpacityFromParams({ params: element.params }),
			blendMode: readBlendModeFromParams({ params: element.params }),
			effects: element.effects ?? [],
		});
	}

	if (element.type === "graphic") {
		return new GraphicNode({
			definitionId: element.definitionId,
			params: element.params,
			duration: element.duration,
			timeOffset: element.startTime,
			trimStart: element.trimStart,
			trimEnd: element.trimEnd,
			transform: buildTransformFromParams({ params: element.params }),
			animations: element.animations,
			opacity: readOpacityFromParams({ params: element.params }),
			blendMode: readBlendModeFromParams({ params: element.params }),
			effects: element.effects ?? [],
			masks: element.masks ?? [],
		});
	}

	return null;
}

function buildTrackNodes({
	tracks,
	mediaMap,
	canvasSize,
	isPreview,
}: {
	tracks: TimelineTrack[];
	mediaMap: Map<string, MediaAsset>;
	canvasSize: TCanvasSize;
	isPreview?: boolean;
}): AnyBaseNode[] {
	const nodes: AnyBaseNode[] = [];

	for (const track of tracks) {
		for (const element of getVisibleSortedElements({ track })) {
			const node = buildElementNode({
				element,
				mediaMap,
				canvasSize,
				isPreview,
			});
			if (node) {
				nodes.push(node);
			}
		}
	}

	return nodes;
}

/**
 * The main track is one node so a transition can find both clips; each clip
 * keeps its id so the descriptor can pick the two sides out.
 */
function buildMainTrackNode({
	track,
	mediaMap,
	canvasSize,
	isPreview,
}: {
	track: VideoTrack | undefined;
	mediaMap: Map<string, MediaAsset>;
	canvasSize: TCanvasSize;
	isPreview?: boolean;
}): MainTrackNode | null {
	if (!track) {
		return null;
	}

	const visibleElements = getVisibleSortedElements({ track });
	// A VideoTrack only holds video/image clips, so the visible elements are
	// main clips even though the shared helper widens to the timeline union.
	const elements = visibleElements as MainClip[];
	const mainTrackNode = new MainTrackNode({ elements });
	const activity = activityRanges(elements);

	for (const element of visibleElements) {
		const node = buildElementNode({
			element,
			mediaMap,
			canvasSize,
			isPreview,
			activity: activity.get(element.id),
		});
		if (!node) {
			continue;
		}
		mainTrackNode.add(node);
		mainTrackNode.nodeIds.set(element.id, node);
	}

	return mainTrackNode;
}

function buildBlurBackgroundNodes({
	track,
	mediaMap,
	blurIntensity,
}: {
	track: TimelineTrack | undefined;
	mediaMap: Map<string, MediaAsset>;
	blurIntensity: number;
}): AnyBaseNode[] {
	if (!track) {
		return [];
	}

	const nodes: AnyBaseNode[] = [];
	const elements = getVisibleSortedElements({ track });

	for (const element of elements) {
		if (element.type !== "video" && element.type !== "image") {
			continue;
		}

		const mediaAsset = mediaMap.get(element.mediaId);
		if (
			!mediaAsset?.file ||
			!mediaAsset?.url ||
			(mediaAsset.type !== "video" && mediaAsset.type !== "image")
		) {
			continue;
		}

		nodes.push(
			new BlurBackgroundNode({
				mediaId: mediaAsset.id,
				url: mediaAsset.url,
				file: mediaAsset.file,
				mediaType: mediaAsset.type,
				duration: element.duration,
				timeOffset: element.startTime,
				trimStart: element.trimStart,
				trimEnd: element.trimEnd,
				retime: element.type === "video" ? element.retime : undefined,
				blurIntensity,
			}),
		);
	}

	return nodes;
}

export type BuildSceneParams = {
	canvasSize: TCanvasSize;
	tracks: SceneTracks;
	mediaAssets: MediaAsset[];
	duration: number;
	background: TBackground;
	isPreview?: boolean;
	bypassEffects?: boolean;
};

export function buildScene({
	canvasSize,
	tracks,
	mediaAssets,
	duration,
	background,
	isPreview,
	bypassEffects = false,
}: BuildSceneParams) {
	const rootNode = new RootNode({ duration });
	const mediaMap = new Map(mediaAssets.map((m) => [m.id, m]));
	const sceneTracks = bypassEffects ? tracksWithoutEffects({ tracks }) : tracks;

	const overlayTracks = sceneTracks.overlay.filter(
		(track) => !("hidden" in track && track.hidden),
	);
	const orderedOverlayTracksBottomToTop = overlayTracks.slice().reverse();
	const mainTrack = sceneTracks.main.hidden ? undefined : sceneTracks.main;

	if (background.type === "blur") {
		const blurNodes = buildBlurBackgroundNodes({
			track: mainTrack,
			mediaMap,
			blurIntensity:
				background.blurIntensity ?? DEFAULT_BACKGROUND_BLUR_INTENSITY,
		});
		for (const node of blurNodes) {
			rootNode.add(node);
		}
	} else if (
		background.type === "color" &&
		background.color !== "transparent"
	) {
		rootNode.add(new ColorNode({ color: background.color }));
	}

	const mainTrackNode = buildMainTrackNode({
		track: mainTrack,
		mediaMap,
		canvasSize,
		isPreview,
	});
	if (mainTrackNode) {
		rootNode.add(mainTrackNode);
	}

	const overlayNodes = buildTrackNodes({
		tracks: orderedOverlayTracksBottomToTop,
		mediaMap,
		canvasSize,
		isPreview,
	});

	for (const node of overlayNodes) {
		rootNode.add(node);
	}

	return rootNode;
}
