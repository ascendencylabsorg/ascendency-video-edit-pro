"use client";

import { useState } from "react";
import type { ParamValues } from "@/params";
import type { Effect } from "@/effects/types";
import type { EffectElement, VideoElement, VisualElement } from "@/timeline";
import { effectsRegistry } from "@/effects";
import { effectToTrackUpdates } from "@/effects/apply-to-all";
import { useEditor } from "@/editor/use-editor";
import { useElementPreview } from "@/timeline/hooks/use-element-preview";
import {
	Section,
	SectionContent,
	SectionHeader,
	SectionTitle,
	SectionFields,
} from "@/components/section";
import { PropertyParamField } from "@/components/editor/panels/properties/components/property-param-field";
import { Button } from "@/components/ui/button";
import { HugeiconsIcon } from "@hugeicons/react";
import {
	Copy01Icon,
	Delete02Icon,
	ViewIcon,
	ViewOffSlashIcon,
	MagicWand05Icon,
} from "@hugeicons/core-free-icons";
import { cn } from "@/utils/ui";
import { generateUUID } from "@/utils/id";
import { Separator } from "@/components/ui/separator";
import { useAssetsPanelStore } from "@/components/editor/panels/assets/assets-panel-store";
import { toast } from "sonner";
import { neutralTemperature, parseHexColour } from "@/colour/white-balance";
import { autoAdjust } from "@/colour/auto-adjust";
import { measureClipFrame } from "@/colour/clip-frame-stats";
import { RELIGHT_EFFECT_TYPE } from "@/effects/definitions/relight";
import { RelightPresets } from "@/relight/components/relight-presets";
import { MyPresetsSection } from "@/effects/components/my-presets-section";
import { RecipesSection } from "@/recipes/components/recipes-section";

const NO_EYEDROPPER_TOOLTIP =
	"Your browser has no eyedropper; use Chrome or Edge.";

export function StandaloneEffectTab({
	element,
	trackId,
}: {
	element: EffectElement;
	trackId: string;
}) {
	const { renderElement, previewUpdates, commit } = useElementPreview({
		trackId,
		elementId: element.id,
		fallback: element,
	});

	const effect: Effect = {
		id: element.id,
		type: element.effectType,
		params: element.params,
		enabled: true,
	};

	const previewParam = (key: string) => (value: number | string | boolean) => {
		previewUpdates({
			params: { ...(renderElement as EffectElement).params, [key]: value },
		});
	};

	const previewParams = (values: Partial<ParamValues>) => {
		const params: ParamValues = { ...(renderElement as EffectElement).params };
		for (const [key, value] of Object.entries(values)) {
			if (value !== undefined) {
				params[key] = value;
			}
		}
		previewUpdates({ params });
	};

	return (
		<div className="flex flex-col h-full">
			<div className="border-b px-3.5 h-11 shrink-0 flex items-center">
				<SectionTitle>Effect</SectionTitle>
			</div>
			<EffectSection
				effect={effect}
				renderParams={(renderElement as EffectElement).params}
				previewParam={previewParam}
				previewParams={previewParams}
				onCommit={commit}
			/>
		</div>
	);
}

export function ClipEffectsTab({
	element,
	trackId,
}: {
	element: VisualElement;
	trackId: string;
}) {
	const [dragIndex, setDragIndex] = useState<number | null>(null);
	const [dropIndex, setDropIndex] = useState<number | null>(null);
	const editor = useEditor();
	const { renderElement, previewUpdates, commit } = useElementPreview({
		trackId,
		elementId: element.id,
		fallback: element,
	});

	const effects: Effect[] = element.effects ?? [];
	const videoElement = element.type === "video" ? element : null;

	const getRenderParams = ({ effectId }: { effectId: string }): ParamValues => {
		return (
			(renderElement as VisualElement).effects?.find((ef) => ef.id === effectId)
				?.params ??
			effects.find((ef) => ef.id === effectId)?.params ??
			{}
		);
	};

	const buildPreviewParam =
		(effectId: string) =>
		(key: string) =>
		(value: number | string | boolean) => {
			const updatedEffects = (
				(renderElement as VisualElement).effects ?? []
			).map((existing) =>
				existing.id !== effectId
					? existing
					: { ...existing, params: { ...existing.params, [key]: value } },
			);
			previewUpdates({ effects: updatedEffects });
		};

	const buildPreviewParams =
		(effectId: string) => (values: Partial<ParamValues>) => {
			const updatedEffects = (
				(renderElement as VisualElement).effects ?? []
			).map((existing) => {
				if (existing.id !== effectId) {
					return existing;
				}
				const params: ParamValues = { ...existing.params };
				for (const [key, value] of Object.entries(values)) {
					if (value !== undefined) {
						params[key] = value;
					}
				}
				return { ...existing, params };
			});
			previewUpdates({ effects: updatedEffects });
		};

	const handleApplyToAll = ({ effect }: { effect: Effect }) => {
		const sceneTracks = editor.scenes.getActiveScene().tracks;
		const track = [
			sceneTracks.main,
			...sceneTracks.overlay,
			...sceneTracks.audio,
		].find((candidate) => candidate.id === trackId);
		if (!track) {
			return;
		}

		const updates = effectToTrackUpdates({
			track,
			sourceElementId: element.id,
			effect,
			makeId: generateUUID,
		});
		if (updates.length === 0) {
			return;
		}

		editor.timeline.updateElements({ updates });
	};

	/**
	 * Levels the clip from its frame at the playhead: grey-world temperature plus a percentile stretch,
	 * written as one update-effect-params command so the three sliders undo together.
	 */
	const handleAutoAdjust = ({
		effect,
		video,
	}: {
		effect: Effect;
		video: VideoElement;
	}) => {
		void (async () => {
			try {
				const asset = editor.media
					.getAssets()
					.find((candidate) => candidate.id === video.mediaId);
				if (!asset) {
					throw new Error("The media for this clip is not available.");
				}
				const stats = await measureClipFrame({
					element: video,
					file: asset.file,
					playheadTime: editor.playback.getCurrentTime(),
				});
				const { brightness, contrast, temperature } = autoAdjust({ stats });
				editor.timeline.updateClipEffectParams({
					trackId,
					elementId: element.id,
					effectId: effect.id,
					params: { brightness, contrast, temperature },
				});
				toast.success("Auto adjust applied");
			} catch (error) {
				toast.error("Could not read this frame.");
				console.error(error);
			}
		})();
	};

	const handleDragStart = ({ index }: { index: number }) => setDragIndex(index);

	const handleDragOver = ({
		event,
		index,
	}: {
		event: React.DragEvent;
		index: number;
	}) => {
		event.preventDefault();
		if (index !== dropIndex) setDropIndex(index);
	};

	const handleDrop = ({ toIndex }: { toIndex: number }) => {
		if (dragIndex !== null && dragIndex !== toIndex) {
			editor.timeline.reorderClipEffects({
				trackId,
				elementId: element.id,
				fromIndex: dragIndex,
				toIndex,
			});
		}
		setDragIndex(null);
		setDropIndex(null);
	};

	const handleDragEnd = () => {
		setDragIndex(null);
		setDropIndex(null);
	};

	return (
		<div className="flex flex-col h-full">
			<div className="border-b px-3.5 h-11 shrink-0 flex items-center">
				<SectionTitle>Effects</SectionTitle>
			</div>
			{effects.length === 0 ? (
				<EmptyView />
			) : (
				<ul className="flex flex-col">
					{effects.map((effect, index) => {
						const resolvedDragIndex = dragIndex ?? -1;
						const isDragging = dragIndex === index;
						const isDropTarget =
							dropIndex === index && dragIndex !== null && dragIndex !== index;
						const showTopDropIndicator =
							isDropTarget && index < resolvedDragIndex;
						const showBottomDropIndicator =
							isDropTarget && index > resolvedDragIndex;

						return (
							<li
								key={effect.id}
								draggable
								onDragStart={() => handleDragStart({ index })}
								onDragOver={(event) => handleDragOver({ event, index })}
								onDrop={() => handleDrop({ toIndex: index })}
								onDragEnd={handleDragEnd}
								className={cn(
									"group list-none",
									isDragging && "opacity-40",
									showTopDropIndicator && "border-t-2 border-primary",
									showBottomDropIndicator && "border-b-2 border-primary",
								)}
							>
								<EffectSection
									effect={effect}
									renderParams={getRenderParams({ effectId: effect.id })}
									previewParam={buildPreviewParam(effect.id)}
									previewParams={buildPreviewParams(effect.id)}
									onCommit={commit}
									onToggle={() =>
										editor.timeline.toggleClipEffect({
											trackId,
											elementId: element.id,
											effectId: effect.id,
										})
									}
									onApplyToAll={() => handleApplyToAll({ effect })}
									onAutoAdjust={
										videoElement
											? () => handleAutoAdjust({ effect, video: videoElement })
											: undefined
									}
									onRemove={() =>
										editor.timeline.removeClipEffect({
											trackId,
											elementId: element.id,
											effectId: effect.id,
										})
									}
								/>
							</li>
						);
					})}
				</ul>
			)}
			<MyPresetsSection element={element} trackId={trackId} />
			<RecipesSection element={element} trackId={trackId} />
		</div>
	);
}

/**
 * Picks a neutral point off the preview and solves the Temperature slider for it, the way CapCut's eyedropper
 * balances colour. Samples are not read from the canvas: the browser's own picker returns an sRGB hex.
 */
function TemperatureEyedropper({
	onPick,
}: {
	onPick: (picked: { temperature: number }) => void;
}) {
	const isSupported = typeof window !== "undefined" && "EyeDropper" in window;

	const handleClick = async () => {
		if (!EyeDropper) return;
		try {
			const { sRGBHex } = await new EyeDropper().open();
			const rgb = parseHexColour({ hex: sRGBHex });
			if (!rgb) return;
			onPick({ temperature: neutralTemperature({ rgb }) });
		} catch {
			// user cancelled the picker
		}
	};

	if (!isSupported) {
		return (
			<span title={NO_EYEDROPPER_TOOLTIP} className="shrink-0 pb-0.5">
				<Button
					variant="outline"
					size="sm"
					disabled
					aria-label={NO_EYEDROPPER_TOOLTIP}
				>
					Eyedropper
				</Button>
			</span>
		);
	}

	return (
		<Button
			variant="outline"
			size="sm"
			className="shrink-0"
			title="Pick something neutral to balance the temperature"
			onClick={handleClick}
		>
			Eyedropper
		</Button>
	);
}

function EmptyView() {
	const setActiveTab = useAssetsPanelStore((s) => s.setActiveTab);

	return (
		<div className="flex flex-col h-full items-center justify-center gap-4 text-center">
			<HugeiconsIcon
				icon={MagicWand05Icon}
				className="size-10 text-muted-foreground"
				strokeWidth={1}
			/>
			<div className="flex flex-col gap-2">
				<h3 className="font-medium text-foreground">No effects</h3>
				<p className="text-muted-foreground text-sm text-balance max-w-44">
					Add effects to this layer from the Assets panel.
				</p>
			</div>
			<Button
				variant="default"
				size="sm"
				onClick={() => setActiveTab("effects")}
			>
				Open effects
			</Button>
		</div>
	);
}

function EffectSection({
	effect,
	renderParams,
	previewParam,
	previewParams,
	onCommit,
	onToggle,
	onApplyToAll,
	onAutoAdjust,
	onRemove,
}: {
	effect: Effect;
	renderParams: ParamValues;
	previewParam: (key: string) => (value: number | string | boolean) => void;
	previewParams: (values: Partial<ParamValues>) => void;
	onCommit: () => void;
	onToggle?: () => void;
	onApplyToAll?: () => void;
	onAutoAdjust?: () => void;
	onRemove?: () => void;
}) {
	const definition = effectsRegistry.get(effect.type);
	const hasEyedropper = effect.type === "colour-adjust";
	const hasPresets = effect.type === RELIGHT_EFFECT_TYPE;

	const handleEyedropperPick = ({ temperature }: { temperature: number }) => {
		previewParam("temperature")(temperature);
		onCommit();
		toast.success(`Temperature set to ${temperature}`);
	};

	// A preset writes every parameter in one preview update, so committing it is a single undo step.
	const handlePresetSelect = (values: ParamValues) => {
		previewParams(values);
		onCommit();
	};

	return (
		<Section
			sectionKey={onToggle ? `clip-effect:${effect.id}` : undefined}
			showTopBorder={false}
		>
			<SectionHeader
				className={cn(onToggle && "cursor-move")}
				trailing={
					onToggle && (
						<div className="flex items-center gap-1">
							<Button
								variant={effect.enabled ? "secondary" : "ghost"}
								size="icon"
								aria-label={`Toggle ${definition.name}`}
								onClick={onToggle}
							>
								<HugeiconsIcon
									icon={effect.enabled ? ViewIcon : ViewOffSlashIcon}
								/>
							</Button>
							<Button
								variant="ghost"
								size="icon"
								aria-label={`Apply ${definition.name} to all clips on this track`}
								onClick={onApplyToAll}
							>
								<HugeiconsIcon icon={Copy01Icon} />
							</Button>
							<Button
								variant="ghost"
								size="icon"
								aria-label={`Remove ${definition.name}`}
								onClick={onRemove}
							>
								<HugeiconsIcon icon={Delete02Icon} />
							</Button>
						</div>
					)
				}
			>
				<SectionTitle
					className={cn(onToggle && !effect.enabled && "text-muted-foreground")}
				>
					{definition.name}
				</SectionTitle>
			</SectionHeader>
			<SectionContent
				className={cn("p-0", onToggle && !effect.enabled && "opacity-50")}
			>
				{hasPresets && (
					<div className="pt-3">
						<RelightPresets
							params={renderParams}
							onSelect={handlePresetSelect}
						/>
					</div>
				)}
				<SectionFields>
					{definition.params.map((param) => {
						const field = (
							<PropertyParamField
								param={param}
								value={renderParams[param.key] ?? param.default}
								onPreview={previewParam(param.key)}
								onCommit={onCommit}
							/>
						);
						const hasEyedropperRow =
							hasEyedropper && param.key === "temperature";

						return (
							<div key={param.key} className="flex flex-col gap-3.5">
								{hasEyedropperRow ? (
									<div className="px-4 flex items-end gap-2">
										<div className="flex-1 min-w-0">{field}</div>
										<TemperatureEyedropper onPick={handleEyedropperPick} />
										<Button
											variant="outline"
											size="sm"
											className="shrink-0"
											disabled={!onAutoAdjust}
											onClick={onAutoAdjust}
										>
											Auto
										</Button>
									</div>
								) : (
									<div className="px-4">{field}</div>
								)}
								<Separator />
							</div>
						);
					})}
				</SectionFields>
			</SectionContent>
		</Section>
	);
}
