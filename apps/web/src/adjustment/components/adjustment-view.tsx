"use client";

import { useCallback, useEffect, useRef } from "react";
import { PanelView } from "@/components/editor/panels/assets/views/base-panel";
import { DraggableItem } from "@/components/editor/panels/assets/draggable-item";
import { EFFECT_TARGET_ELEMENT_TYPES } from "@/effects";
import { effectPreviewService } from "@/services/renderer/effect-preview";
import { useEditor } from "@/editor/use-editor";
import { buildEffectElement } from "@/timeline/element-utils";
import { playSpan } from "@/preview/auto-preview";
import { addMediaTime } from "@/wasm";
import type { EffectDefinition } from "@/effects/types";
import { adjustmentDefinitions } from "../adjustments";

export function AdjustmentView() {
	const definitions = adjustmentDefinitions();

	return (
		<PanelView title="Adjustment">
			<div className="flex flex-col gap-4">
				<p className="text-muted-foreground text-xs">
					An adjustment clip changes everything under it for as long as it
					lasts.
				</p>
				<div
					className="grid gap-2"
					style={{
						gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))",
					}}
				>
					{definitions.map((definition) => (
						<AdjustmentItem key={definition.type} definition={definition} />
					))}
				</div>
			</div>
		</PanelView>
	);
}

function AdjustmentPreviewCanvas({ effectType }: { effectType: string }) {
	const canvasRef = useRef<HTMLCanvasElement>(null);

	useEffect(() => {
		const render = () => {
			if (canvasRef.current) {
				effectPreviewService.renderPreview({
					effectType,
					params: {},
					targetCanvas: canvasRef.current,
				});
			}
		};

		render();
		return effectPreviewService.onPreviewImageReady({ callback: render });
	}, [effectType]);

	return <canvas ref={canvasRef} className="size-full" />;
}

function AdjustmentItem({ definition }: { definition: EffectDefinition }) {
	const editor = useEditor();

	const handleAddToTimeline = useCallback(() => {
		const currentTime = editor.playback.getCurrentTime();
		const element = buildEffectElement({
			effectType: definition.type,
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
	}, [editor, definition.type]);

	const preview = <AdjustmentPreviewCanvas effectType={definition.type} />;

	return (
		<DraggableItem
			name={definition.name}
			preview={preview}
			dragData={{
				id: definition.type,
				name: definition.name,
				type: "effect",
				effectType: definition.type,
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
