"use client";

import { useEffect, useRef, useCallback } from "react";
import { PanelView } from "@/components/editor/panels/assets/views/base-panel";
import { DraggableItem } from "@/components/editor/panels/assets/draggable-item";
import { effectsRegistry, EFFECT_TARGET_ELEMENT_TYPES } from "@/effects";
import { effectPreviewService } from "@/services/renderer/effect-preview";
import { useEditor } from "@/editor/use-editor";
import { buildEffectElement } from "@/timeline/element-utils";
import { playSpan } from "@/preview/auto-preview";
import { addMediaTime } from "@/wasm";
import type { EffectDefinition } from "@/effects/types";
import { BACKGROUND_EFFECT_TYPE } from "@/effects/definitions/background";
import { RELIGHT_EFFECT_TYPE } from "@/effects/definitions/relight";
import { Button } from "@/components/ui/button";
import { findElement } from "@/editing/stage";
import { LOOKS, lookKey, type LookDefinition } from "@/colour/looks";
import { LOOK_EFFECT_TYPE } from "@/editing/constants";
import { buildLookClip } from "@/effects/look-clip";
import type { ParamValues } from "@/params";

export function EffectsView() {
	const effects = effectsRegistry.getAll();

	return (
		<PanelView title="Effects">
			<div className="flex flex-col gap-4">
				<section className="flex flex-col gap-2">
					<h3 className="text-xs font-medium text-muted-foreground">Filters</h3>
					<FiltersGrid />
				</section>
				<section className="flex flex-col gap-2">
					<h3 className="text-xs font-medium text-muted-foreground">Effects</h3>
					<EffectsGrid effects={effects} />
				</section>
			</div>
		</PanelView>
	);
}

function FiltersGrid() {
	return (
		<div
			className="grid gap-2"
			style={{ gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))" }}
		>
			{LOOKS.map((look) => (
				<LookItem key={lookKey(look)} look={look} />
			))}
		</div>
	);
}

function EffectsGrid({ effects }: { effects: EffectDefinition[] }) {
	return (
		<div
			className="grid gap-2"
			style={{ gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))" }}
		>
			{effects.map((effect) =>
				isPersonMaskEffectType({ effectType: effect.type }) ? (
					<PersonMaskEffectItem key={effect.type} effectType={effect.type} />
				) : (
					<EffectItem key={effect.type} effect={effect} />
				),
			)}
		</div>
	);
}

/** These effects shade the person mask, so they need a video source. */
function isPersonMaskEffectType({
	effectType,
}: {
	effectType: string;
}): boolean {
	return (
		effectType === BACKGROUND_EFFECT_TYPE || effectType === RELIGHT_EFFECT_TYPE
	);
}

/**
 * This effect needs a video source, so never offer it as a standalone adjustment
 * layer. It can only be added to a selected video, once per clip.
 */
function PersonMaskEffectItem({ effectType }: { effectType: string }) {
	const editor = useEditor();
	const label =
		effectType === RELIGHT_EFFECT_TYPE ? "Relight" : "Background separation";
	const selectedVideo = useEditor((core) => {
		const selection = core.selection.getSnapshot().selectedElements;
		const scene = core.scenes.getActiveSceneOrNull();
		if (selection.length !== 1 || !scene) return null;
		const target = selection[0];
		const element = findElement({ tracks: scene.tracks, ...target })?.element;
		return element?.type === "video" &&
			!element.effects?.some((effect) => effect.type === effectType)
			? target
			: null;
	});

	return (
		<div className="flex flex-col gap-2 text-xs">
			<span>{label}</span>
			<Button
				variant="outline"
				size="sm"
				disabled={!selectedVideo}
				onClick={() => {
					if (selectedVideo)
						editor.timeline.addClipEffect({ ...selectedVideo, effectType });
				}}
			>
				Add to video
			</Button>
			<span className="text-muted-foreground">
				Select one video to add. Adjust existing {label.toLowerCase()} in the
				clip’s Effects panel.
			</span>
		</div>
	);
}

function EffectPreviewCanvas({
	effectType,
	params = {},
}: {
	effectType: string;
	params?: ParamValues;
}) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const paramsKey = JSON.stringify(params);

	useEffect(() => {
		const render = () => {
			if (canvasRef.current) {
				effectPreviewService.renderPreview({
					effectType,
					params,
					targetCanvas: canvasRef.current,
				});
			}
		};

		render();
		return effectPreviewService.onPreviewImageReady({ callback: render });
		// params is compared by value: its object identity changes on every render.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [effectType, paramsKey]);

	return <canvas ref={canvasRef} className="size-full" />;
}

function EffectItem({ effect }: { effect: EffectDefinition }) {
	const editor = useEditor();

	const handleAddToTimeline = useCallback(() => {
		const currentTime = editor.playback.getCurrentTime();
		const element = buildEffectElement({
			effectType: effect.type,
			startTime: currentTime,
		});

		editor.timeline.insertElement({
			placement: { mode: "auto", trackType: "effect" },
			element,
		});

		playSpan({
			playback: editor.playback,
			start: element.startTime,
			end: addMediaTime({ a: element.startTime, b: element.duration }),
		});
	}, [editor, effect.type]);

	const preview = <EffectPreviewCanvas effectType={effect.type} />;

	return (
		<DraggableItem
			name={effect.name}
			preview={preview}
			dragData={{
				id: effect.type,
				name: effect.name,
				type: "effect",
				effectType: effect.type,
				targetElementTypes: EFFECT_TARGET_ELEMENT_TYPES,
			}}
			onAddToTimeline={handleAddToTimeline}
			aspectRatio={1}
			isRounded
			variant="card"
			containerClassName="w-full"
		/>
	);
}

function LookItem({ look }: { look: LookDefinition }) {
	const editor = useEditor();

	const handleAddToTimeline = useCallback(() => {
		const element = buildLookClip({
			look,
			startTime: editor.playback.getCurrentTime(),
		});

		editor.timeline.insertElement({
			placement: { mode: "auto", trackType: "effect" },
			element,
		});

		playSpan({
			playback: editor.playback,
			start: element.startTime,
			end: addMediaTime({ a: element.startTime, b: element.duration }),
		});
	}, [editor, look]);

	const preview = (
		<EffectPreviewCanvas
			effectType={LOOK_EFFECT_TYPE}
			params={{ look: lookKey(look) }}
		/>
	);

	return (
		<DraggableItem
			name={look.name}
			preview={preview}
			dragData={{
				id: `look-${lookKey(look)}`,
				name: look.name,
				type: "effect",
				effectType: LOOK_EFFECT_TYPE,
				targetElementTypes: EFFECT_TARGET_ELEMENT_TYPES,
			}}
			onAddToTimeline={handleAddToTimeline}
			aspectRatio={1}
			isRounded
			variant="card"
			containerClassName="w-full"
		/>
	);
}
