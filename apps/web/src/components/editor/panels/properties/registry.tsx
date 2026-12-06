import type { ReactNode } from "react";
import type {
	EffectElement,
	GraphicElement,
	ImageElement,
	MaskableElement,
	RetimableElement,
	StickerElement,
	TextElement,
	VisualElement,
	VideoElement,
	AudioElement,
	TimelineElement,
} from "@/timeline";
import type { MediaAsset } from "@/media/types";
import { HugeiconsIcon } from "@hugeicons/react";
import {
	TextFontIcon,
	ArrowExpandIcon,
	ArrowRightDoubleIcon,
	RainDropIcon,
	MusicNote03Icon,
	MagicWand05Icon,
	DashboardSpeed02Icon,
	Motion02Icon,
	Film02Icon,
} from "@hugeicons/core-free-icons";
import { ElementParamsTab } from "./components/element-params-tab";
import { TypewriterSection } from "@/text/components/typewriter-section";
import { StyleApplyAllSection } from "@/text/components/style-apply-all-section";
import { TextClipSpeechSection } from "@/speech/components/text-clip-speech-section";
import { FollowSection } from "@/tracking/components/follow-section";
import {
	ClipEffectsTab,
	StandaloneEffectTab,
} from "@/effects/components/effects-tab";
import { MasksTab } from "@/masks/components/masks-tab";
import { SpeedTab } from "@/speed/components/speed-tab";
import { TransitionTab } from "@/transitions/components/transition-tab";
import { AnimationsTab } from "@/motion/components/animations-tab";
import { SilenceTools } from "@/audio-analysis/components/silence-tools";
import { ScenesTab } from "@/media-index/components/scenes-tab";
import { StabiliseSection } from "@/stabilise/components/stabilise-section";
import { DeflickerSection } from "@/deflicker/components/deflicker-section";
import { FadeTools } from "@/audio-analysis/components/fade-tools";
import { DuckingTools } from "@/audio-analysis/components/ducking-tools";
import { BeatTools } from "@/audio-analysis/components/beat-tools";
import { TranscriptTab } from "@/transcript-edit/components/transcript-tab";
import { LoudnessTools } from "@/audio-analysis/components/loudness-tools";
import { GraphicTab } from "@/graphics/components/graphic-tab";
import { ReframeSection } from "@/reframe/components/reframe-section";
import { LayoutSection } from "@/media/components/layout-section";
import { UpscaleSection } from "@/upscale/components/upscale-section";
import { OcShapesIcon } from "@/components/icons";

const TRANSFORM_PARAM_KEYS = [
	"transform.positionX",
	"transform.positionY",
	"transform.scaleX",
	"transform.scaleY",
	"transform.rotate",
	"transform.flipX",
	"transform.flipY",
	"transform.cropLeft",
	"transform.cropRight",
	"transform.cropTop",
	"transform.cropBottom",
] as const;

const BLENDING_PARAM_KEYS = ["opacity", "blendMode"] as const;
const AUDIO_PARAM_KEYS = ["volume", "muted", "reduceNoise", "voice"] as const;
const TEXT_PARAM_KEYS = [
	"content",
	"fontFamily",
	"fontSize",
	"color",
	"textAlign",
	"fontWeight",
	"fontStyle",
	"textDecoration",
	"textCase",
	"letterSpacing",
	"lineHeight",
	"wrapWidth",
	"stroke.enabled",
	"stroke.color",
	"stroke.width",
	"shadow.enabled",
	"shadow.color",
	"shadow.blur",
	"shadow.offsetX",
	"shadow.offsetY",
	"glow.enabled",
	"glow.color",
	"glow.size",
	"reveal",

	"background.enabled",
	"background.color",
	"background.cornerRadius",
	"background.paddingX",
	"background.paddingY",
	"background.offsetX",
	"background.offsetY",
] as const;

export type TabContentProps = {
	trackId: string;
};

export type PropertiesTabDef = {
	id: string;
	label: string;
	icon: ReactNode;
	content: (props: TabContentProps) => ReactNode;
};

export type ElementPropertiesConfig = {
	defaultTab: string;
	tabs: PropertiesTabDef[];
};

function buildTransformTab({
	element,
	after,
}: {
	element: VisualElement;
	after?: (props: TabContentProps) => ReactNode;
}): PropertiesTabDef {
	return {
		id: "transform",
		label: "Transform",
		icon: <HugeiconsIcon icon={ArrowExpandIcon} size={16} />,
		content: ({ trackId }) => (
			<>
				<ElementParamsTab
					element={element}
					trackId={trackId}
					paramKeys={TRANSFORM_PARAM_KEYS}
					sectionKey="transform"
				/>
				{element.type === "video" && (
					<>
						<StabiliseSection element={element} trackId={trackId} />
						<DeflickerSection element={element} trackId={trackId} />
					</>
				)}
				{after?.({ trackId })}
				{(element.type === "image" || element.type === "video") && (
					<UpscaleSection element={element} trackId={trackId} />
				)}
			</>
		),
	};
}

function buildAnimationsTab({
	element,
}: {
	element: VisualElement;
}): PropertiesTabDef {
	return {
		id: "animations",
		label: "Animations",
		icon: <HugeiconsIcon icon={Motion02Icon} size={16} />,
		content: ({ trackId }) => (
			<AnimationsTab element={element} trackId={trackId} />
		),
	};
}

function buildBlendingTab({
	element,
}: {
	element: VisualElement;
}): PropertiesTabDef {
	return {
		id: "blending",
		label: "Blending",
		icon: <HugeiconsIcon icon={RainDropIcon} size={16} />,
		content: ({ trackId }) => (
			<ElementParamsTab
				element={element}
				trackId={trackId}
				paramKeys={BLENDING_PARAM_KEYS}
				sectionKey="blending"
			/>
		),
	};
}

function buildAudioTab({
	element,
}: {
	element: AudioElement | VideoElement;
}): PropertiesTabDef {
	return {
		id: "audio",
		label: "Audio",
		icon: <HugeiconsIcon icon={MusicNote03Icon} size={16} />,
		content: ({ trackId }) => (
			<>
				<LoudnessTools element={element} trackId={trackId} />
				<ElementParamsTab
					element={element}
					trackId={trackId}
					paramKeys={AUDIO_PARAM_KEYS}
					sectionKey="audio"
				/>
				<FadeTools element={element} trackId={trackId} />
				<SilenceTools element={element} trackId={trackId} />
				<DuckingTools element={element} trackId={trackId} />
				<BeatTools element={element} trackId={trackId} />
			</>
		),
	};
}

function buildTranscriptTab({
	element,
}: {
	element: AudioElement | VideoElement;
}): PropertiesTabDef {
	return {
		id: "transcript",
		label: "Transcript",
		icon: <HugeiconsIcon icon={TextFontIcon} size={16} />,
		content: ({ trackId }) => (
			<TranscriptTab element={element} trackId={trackId} />
		),
	};
}

function buildSpeedTab({
	element,
}: {
	element: RetimableElement;
}): PropertiesTabDef {
	return {
		id: "speed",
		label: "Speed",
		icon: <HugeiconsIcon icon={DashboardSpeed02Icon} size={16} />,
		content: ({ trackId }) => <SpeedTab element={element} trackId={trackId} />,
	};
}

function buildTransitionTab({
	element,
}: {
	element: VideoElement | ImageElement;
}): PropertiesTabDef {
	return {
		id: "transition",
		label: "Transition",
		icon: <HugeiconsIcon icon={ArrowRightDoubleIcon} size={16} />,
		content: ({ trackId }) => (
			<TransitionTab element={element} trackId={trackId} />
		),
	};
}

function buildMasksTab({
	element,
}: {
	element: MaskableElement;
}): PropertiesTabDef {
	return {
		id: "masks",
		label: "Masks",
		icon: <OcShapesIcon size={16} />,
		content: ({ trackId }) => <MasksTab element={element} trackId={trackId} />,
	};
}

function buildClipEffectsTab({
	element,
}: {
	element: VisualElement;
}): PropertiesTabDef {
	return {
		id: "effects",
		label: "Effects",
		icon: <HugeiconsIcon icon={MagicWand05Icon} size={16} />,
		content: ({ trackId }) => (
			<ClipEffectsTab element={element} trackId={trackId} />
		),
	};
}

function buildScenesTab({
	element,
}: {
	element: VideoElement;
}): PropertiesTabDef {
	return {
		id: "scenes",
		label: "Scenes",
		icon: <HugeiconsIcon icon={Film02Icon} size={16} />,
		content: ({ trackId }) => <ScenesTab element={element} trackId={trackId} />,
	};
}

function buildTextTab({ element }: { element: TextElement }): PropertiesTabDef {
	return {
		id: "text",
		label: "Text",
		icon: <HugeiconsIcon icon={TextFontIcon} size={16} />,
		content: ({ trackId }) => (
			<>
				<ElementParamsTab
					element={element}
					trackId={trackId}
					paramKeys={TEXT_PARAM_KEYS}
					sectionKey="text"
				/>
				<TypewriterSection element={element} trackId={trackId} />
				<StyleApplyAllSection element={element} trackId={trackId} />
				<TextClipSpeechSection element={element} trackId={trackId} />
				<FollowSection element={element} trackId={trackId} />
			</>
		),
	};
}

function buildGraphicTab({
	element,
}: {
	element: GraphicElement;
}): PropertiesTabDef {
	return {
		id: "graphic",
		label: "Graphic",
		icon: <OcShapesIcon size={16} />,
		content: ({ trackId }) => (
			<GraphicTab element={element} trackId={trackId} />
		),
	};
}

function buildStandaloneEffectTab({
	element,
}: {
	element: EffectElement;
}): PropertiesTabDef {
	return {
		id: "effects",
		label: "Effects",
		icon: <HugeiconsIcon icon={MagicWand05Icon} size={16} />,
		content: ({ trackId }) => (
			<StandaloneEffectTab element={element} trackId={trackId} />
		),
	};
}

function getTextConfig({
	element,
}: {
	element: TextElement;
}): ElementPropertiesConfig {
	return {
		defaultTab: "text",
		tabs: [
			buildTextTab({ element }),
			buildTransformTab({ element }),
			buildAnimationsTab({ element }),
			buildBlendingTab({ element }),
		],
	};
}

function getVideoConfig({
	element,
	mediaAsset,
}: {
	element: VideoElement;
	mediaAsset: MediaAsset | undefined;
}): ElementPropertiesConfig {
	const showAudioTab = mediaAsset?.hasAudio !== false;
	return {
		defaultTab: "transform",
		tabs: [
			buildTransformTab({
				element,
				after: ({ trackId }) => (
					<>
						<ReframeSection element={element} trackId={trackId} />
						<LayoutSection element={element} trackId={trackId} />
					</>
				),
			}),
			buildAnimationsTab({ element }),
			...(showAudioTab ? [buildAudioTab({ element })] : []),
			...(showAudioTab ? [buildTranscriptTab({ element })] : []),
			buildSpeedTab({ element }),
			buildBlendingTab({ element }),
			buildMasksTab({ element }),
			buildClipEffectsTab({ element }),
			buildScenesTab({ element }),
			...(element.transitionOut ? [buildTransitionTab({ element })] : []),
		],
	};
}

function getImageConfig({
	element,
}: {
	element: ImageElement;
}): ElementPropertiesConfig {
	return {
		defaultTab: "transform",
		tabs: [
			buildTransformTab({
				element,
				after: ({ trackId }) => (
					<LayoutSection element={element} trackId={trackId} />
				),
			}),
			buildAnimationsTab({ element }),
			buildBlendingTab({ element }),
			buildMasksTab({ element }),
			buildClipEffectsTab({ element }),
			...(element.transitionOut ? [buildTransitionTab({ element })] : []),
		],
	};
}

function getStickerConfig({
	element,
}: {
	element: StickerElement;
}): ElementPropertiesConfig {
	return {
		defaultTab: "transform",
		tabs: [
			buildTransformTab({ element }),
			buildAnimationsTab({ element }),
			buildBlendingTab({ element }),
			buildClipEffectsTab({ element }),
		],
	};
}

function getGraphicConfig({
	element,
}: {
	element: GraphicElement;
}): ElementPropertiesConfig {
	return {
		defaultTab: "graphic",
		tabs: [
			buildGraphicTab({ element }),
			buildTransformTab({ element }),
			buildBlendingTab({ element }),
			buildMasksTab({ element }),
			buildClipEffectsTab({ element }),
		],
	};
}

function getAudioConfig({
	element,
}: {
	element: AudioElement;
}): ElementPropertiesConfig {
	return {
		defaultTab: "audio",
		tabs: [
			buildAudioTab({ element }),
			buildTranscriptTab({ element }),
			buildSpeedTab({ element }),
		],
	};
}

function getEffectConfig({
	element,
}: {
	element: EffectElement;
}): ElementPropertiesConfig {
	return {
		defaultTab: "effects",
		tabs: [buildStandaloneEffectTab({ element })],
	};
}

export function getPropertiesConfig({
	element,
	mediaAssets,
}: {
	element: TimelineElement;
	mediaAssets: MediaAsset[];
}): ElementPropertiesConfig {
	switch (element.type) {
		case "text":
			return getTextConfig({ element });
		case "video": {
			const mediaAsset = mediaAssets.find((a) => a.id === element.mediaId);
			return getVideoConfig({ element, mediaAsset });
		}
		case "image":
			return getImageConfig({ element });
		case "sticker":
			return getStickerConfig({ element });
		case "graphic":
			return getGraphicConfig({ element });
		case "audio":
			return getAudioConfig({ element });
		case "effect":
			return getEffectConfig({ element });
	}
}
