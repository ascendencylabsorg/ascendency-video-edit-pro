"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { DraggableItem } from "@/components/editor/panels/assets/draggable-item";
import { PanelView } from "@/components/editor/panels/assets/views/base-panel";
import { AddTransitionCommand } from "@/commands/timeline/element/transitions";
import { useEditor } from "@/editor/use-editor";
import { transitionPreviewService } from "@/services/renderer/transition-preview";
import { loadTransitionPresets } from "@/transitions/load-presets";
import { groupPresets } from "@/transitions/presets";
import { findTargetCut } from "@/transitions/target-cut";
import { transitionWindows } from "@/transitions/render-plan";
import { playSpan } from "@/preview/auto-preview";
import {
	TRANSITION_MESSAGES,
	type TransitionPreset,
} from "@/transitions/types";
import type { TimelineDragData } from "@/timeline/drag";

/** One sweep of a card's preview, then a beat at the end before it repeats. */
const HOVER_TRAVEL_MS = 1000;
const HOVER_HOLD_MS = 300;

export function TransitionsView() {
	const groups = useMemo(() => groupPresets(loadTransitionPresets()), []);

	if (groups.length === 0) {
		return (
			<PanelView title="Transitions">
				<p className="text-muted-foreground p-4 text-sm">
					Transitions need the GPU renderer, which did not load in this browser.
				</p>
			</PanelView>
		);
	}

	return (
		<PanelView title="Transitions">
			{groups.map((group, index) => (
				<div
					key={group.category}
					className={index === groups.length - 1 ? undefined : "mb-4"}
				>
					<h3 className="text-muted-foreground mb-2 text-xs font-medium">
						{group.label}
					</h3>
					<div
						className="grid gap-2"
						style={{
							gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))",
						}}
					>
						{group.presets.map((preset) => (
							<TransitionItem key={preset.id} preset={preset} />
						))}
					</div>
				</div>
			))}
		</PanelView>
	);
}

function TransitionItem({ preset }: { preset: TransitionPreset }) {
	const editor = useEditor();
	const [isHovered, setIsHovered] = useState(false);

	const handleAddToTimeline = useCallback(() => {
		const main = editor.scenes.getActiveScene().tracks.main.elements;
		const target = findTargetCut(main, editor.playback.getCurrentTime());

		if (!target) {
			toast.error(TRANSITION_MESSAGES["not-adjacent"]);
			return;
		}

		const command = new AddTransitionCommand({
			elementId: target.elementId,
			preset,
		});
		editor.command.execute({ command });

		if (command.refusal) {
			toast.error(TRANSITION_MESSAGES[command.refusal]);
			return;
		}

		toast.success(`${preset.name} added`);

		// Play the window the transition actually landed in, so the cut is visible straight away.
		const span = transitionWindows(
			editor.scenes.getActiveScene().tracks.main.elements,
		).find((candidate) => candidate.fromId === target.elementId);
		if (span) {
			playSpan({
				playback: editor.playback,
				start: span.start,
				end: span.end,
			});
		}
	}, [editor, preset]);

	// Transitions are not draggable yet, but DraggableItem still takes drag data.
	const dragData: TimelineDragData = {
		id: preset.id,
		name: preset.name,
		type: "effect",
		effectType: preset.id,
		targetElementTypes: [],
	};

	return (
		<div
			onPointerEnter={() => setIsHovered(true)}
			onPointerLeave={() => setIsHovered(false)}
		>
			<DraggableItem
				name={preset.name}
				preview={
					<TransitionPreviewCanvas presetId={preset.id} isHovered={isHovered} />
				}
				dragData={dragData}
				onAddToTimeline={handleAddToTimeline}
				aspectRatio={1}
				isRounded
				variant="card"
				containerClassName="w-full"
				isDraggable={false}
			/>
		</div>
	);
}

function TransitionPreviewCanvas({
	presetId,
	isHovered,
}: {
	presetId: string;
	isHovered: boolean;
}) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const progressRef = useRef(0.5);
	const frameRef = useRef<number | null>(null);

	const draw = useCallback(
		(progress: number) => {
			progressRef.current = progress;
			const canvas = canvasRef.current;
			if (!canvas) return;
			transitionPreviewService.renderPreview({
				presetId,
				progress,
				targetCanvas: canvas,
			});
		},
		[presetId],
	);

	useEffect(
		() =>
			transitionPreviewService.onPreviewImageReady({
				callback: () => draw(progressRef.current),
			}),
		[draw],
	);

	useEffect(() => {
		const stop = () => {
			if (frameRef.current !== null) {
				cancelAnimationFrame(frameRef.current);
				frameRef.current = null;
			}
		};

		const prefersReducedMotion =
			typeof window !== "undefined" &&
			window.matchMedia("(prefers-reduced-motion: reduce)").matches;

		if (!isHovered || prefersReducedMotion) {
			stop();
			draw(0.5);
			return stop;
		}

		const startedAt = performance.now();
		const step = (now: number) => {
			const elapsed = (now - startedAt) % (HOVER_TRAVEL_MS + HOVER_HOLD_MS);
			draw(Math.min(elapsed / HOVER_TRAVEL_MS, 1));
			frameRef.current = requestAnimationFrame(step);
		};

		draw(0);
		frameRef.current = requestAnimationFrame(step);
		return stop;
	}, [draw, isHovered]);

	return <canvas ref={canvasRef} className="size-full" />;
}
