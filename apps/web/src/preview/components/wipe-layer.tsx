"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useDeepCompareEffect from "use-deep-compare-effect";
import { useEditor } from "@/editor/use-editor";
import { useRafLoop } from "@/hooks/use-raf-loop";
import { CanvasRenderer } from "@/services/renderer/canvas-renderer";
import { buildScene } from "@/services/renderer/scene-builder";
import type { RootNode } from "@/services/renderer/nodes/root-node";
import { TICKS_PER_SECOND } from "@/wasm";
import { calculateTotalDuration } from "@/timeline";
import { usePreviewStore } from "@/preview/preview-store";
import { WIPE_DEFAULT, wipeClipPath, wipeFromPointer } from "@/preview/wipe";
import { createPreviewFrameRenderer } from "./preview-frame-renderer";

const LINE_SHADOW = "0 0 0 1px rgba(0, 0, 0, 0.6)";

/**
 * Split preview: a second render pass of the untouched input scene, painted
 * into its own canvas and clipped to the left of a draggable line. The main
 * preview keeps showing the final scene underneath.
 */
export function WipeLayer({
	nativeWidth,
	nativeHeight,
}: {
	nativeWidth?: number;
	nativeHeight?: number;
}) {
	const editor = useEditor();
	const activeProject = useEditor((e) => e.project.getActive());
	const tracks = useEditor(
		(e) => e.timeline.getPreviewTracks() ?? e.scenes.getActiveScene().tracks,
	);
	const mediaAssets = useEditor((e) => e.editing.previewMediaAssets());
	const wipe = usePreviewStore((state) => state.wipe) ?? WIPE_DEFAULT;
	const setWipe = usePreviewStore((state) => state.setWipe);

	const width = nativeWidth ?? 0;
	const height = nativeHeight ?? 0;
	const fps = activeProject?.settings.fps;
	const background = activeProject?.settings.background;

	const layerRef = useRef<HTMLDivElement>(null);
	const targetCanvasRef = useRef<HTMLCanvasElement | null>(null);
	const draggingRef = useRef(false);
	const [renderFrame] = useState(() => createPreviewFrameRenderer<RootNode>());
	const [inputTree, setInputTree] = useState<RootNode | null>(null);

	useDeepCompareEffect(() => {
		if (!activeProject || width <= 0 || height <= 0) {
			setInputTree(null);
			return;
		}

		const duration = calculateTotalDuration({ tracks });
		const renderTree = buildScene({
			tracks,
			mediaAssets,
			duration,
			canvasSize: { width, height },
			background: activeProject.settings.background,
			isPreview: true,
			bypassEffects: true,
		});

		setInputTree(renderTree);
	}, [tracks, mediaAssets, background, width, height, activeProject]);

	// Same size and frame rate as the main preview renderer, so both passes
	// agree on the frame and the composited pixels line up.
	const renderer = useMemo(() => {
		if (width <= 0 || height <= 0 || !fps) {
			return null;
		}

		return new CanvasRenderer({ width, height, fps });
	}, [width, height, fps]);

	// CanvasRenderer.getOutputCanvas() hands back the single shared compositor
	// canvas (the main preview mounts it), so this pass draws its frame into
	// its own canvas via renderToCanvas instead of mounting a second output.
	const inputRenderer = useMemo(() => {
		if (!renderer) {
			return null;
		}

		return {
			render: async ({ node, time }: { node: RootNode; time: number }) => {
				const targetCanvas = targetCanvasRef.current;
				if (!targetCanvas) return;
				await renderer.renderToCanvas({ node, time, targetCanvas });
			},
		};
	}, [renderer]);

	// Own the overlay canvas here: created imperatively and appended to the
	// clipped layer, then torn down with the renderer.
	useEffect(() => {
		const layer = layerRef.current;
		if (!layer || !renderer) return;

		const canvas = document.createElement("canvas");
		canvas.width = renderer.width;
		canvas.height = renderer.height;
		canvas.style.display = "block";
		canvas.style.width = "100%";
		canvas.style.height = "100%";
		canvas.style.pointerEvents = "none";
		targetCanvasRef.current = canvas;
		layer.appendChild(canvas);

		return () => {
			if (targetCanvasRef.current === canvas) {
				targetCanvasRef.current = null;
			}
			if (canvas.parentElement === layer) {
				layer.removeChild(canvas);
			}
			canvas.width = 1;
			canvas.height = 1;
		};
	}, [renderer]);

	const render = useCallback(() => {
		if (!renderer || !inputTree || !inputRenderer) return;

		const renderTime = Math.min(
			editor.playback.getCurrentTime(),
			editor.timeline.getLastFrameTime(),
		);
		const ticksPerFrame = Math.round(
			(TICKS_PER_SECOND * renderer.fps.denominator) / renderer.fps.numerator,
		);
		const frame = Math.floor(renderTime / ticksPerFrame);

		void renderFrame({
			renderer: inputRenderer,
			node: inputTree,
			time: renderTime,
			frame,
		});
	}, [
		renderer,
		inputTree,
		inputRenderer,
		renderFrame,
		editor.playback,
		editor.timeline,
	]);

	useRafLoop(render);

	const updateWipeFromPointer = useCallback(
		({ clientX }: { clientX: number }) => {
			const layer = layerRef.current;
			if (!layer) return;
			const rect = layer.getBoundingClientRect();
			setWipe({
				value: wipeFromPointer({
					clientX,
					left: rect.left,
					width: rect.width,
				}),
			});
		},
		[setWipe],
	);

	const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
		draggingRef.current = true;
		event.currentTarget.setPointerCapture(event.pointerId);
	};

	const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
		if (!draggingRef.current) return;
		updateWipeFromPointer({ clientX: event.clientX });
	};

	const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
		if (!draggingRef.current) return;
		draggingRef.current = false;
		event.currentTarget.releasePointerCapture(event.pointerId);
	};

	return (
		<div className="pointer-events-none absolute inset-0 z-10">
			<div
				ref={layerRef}
				className="pointer-events-none absolute inset-0"
				style={{ clipPath: wipeClipPath({ wipe }) }}
			/>
			<div
				className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white"
				style={{ left: `${wipe * 100}%`, boxShadow: LINE_SHADOW }}
			/>
			<div
				className="absolute top-1/2 size-5 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize rounded-full bg-white"
				style={{
					left: `${wipe * 100}%`,
					boxShadow: LINE_SHADOW,
					pointerEvents: "auto",
				}}
				onPointerDown={handlePointerDown}
				onPointerMove={handlePointerMove}
				onPointerUp={handlePointerUp}
				onPointerCancel={handlePointerUp}
			/>
			<span className="absolute top-2 left-2 rounded bg-black/60 px-1.5 py-0.5 text-xs text-white">
				Before
			</span>
			<span className="absolute top-2 right-2 rounded bg-black/60 px-1.5 py-0.5 text-xs text-white">
				After
			</span>
		</div>
	);
}
