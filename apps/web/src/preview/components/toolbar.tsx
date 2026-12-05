"use client";

import { useState, useEffect } from "react";
import { useEditor } from "@/editor/use-editor";
import { formatTimecode } from "opencut-wasm";
import { invokeAction } from "@/actions";
import { tooltipWithShortcut } from "@/actions/shortcut-label";
import { EditableTimecode } from "@/components/editable-timecode";
import { Button } from "@/components/ui/button";
import {
	CursorIcon,
	FullScreenIcon,
	HandGripIcon,
	MagnetIcon,
	PauseIcon,
	PlayIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Separator } from "@/components/ui/separator";
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import {
	Select,
	SelectTrigger,
	SelectContent,
	SelectItem,
	SelectSeparator,
} from "@/components/ui/select";
import { PREVIEW_ZOOM_PRESETS } from "@/preview/zoom";
import { usePreviewViewport } from "./preview-viewport";
import { GridPopover } from "./guide-popover";
import { usePreviewStore } from "@/preview/preview-store";
import { WIPE_DEFAULT } from "@/preview/wipe";
import type { MediaTime } from "@/wasm";

export function PreviewToolbar({
	onToggleFullscreen,
}: {
	onToggleFullscreen: () => void;
}) {
	return (
		<div className="grid grid-cols-[1fr_auto_1fr] items-center pb-3 pt-5 px-5">
			<TimecodeDisplay />
			<PlayPauseButton />
			<div className="justify-self-end flex items-center gap-2.5">
				<CompareToggle />
				<SplitToggle />
				<CanvasToolToggle />
				<ZoomSelect />
				<Separator orientation="vertical" className="h-4" />
				{/* v0.4.0 */}
				{/* <GridPopover>
					<Button
						variant={activeGuideDefinition ? "secondary" : "text"}
						size="icon"
					>
						{activeGuideDefinition ? (
							activeGuideDefinition.renderTriggerIcon()
						) : (
							<HugeiconsIcon icon={GridTableIcon} />
						)}
					</Button>
				</GridPopover> */}
				<Button variant="text" onClick={onToggleFullscreen}>
					<HugeiconsIcon icon={FullScreenIcon} />
				</Button>
			</div>
		</div>
	);
}

function TimecodeDisplay() {
	const editor = useEditor();
	const totalDuration = useEditor((e) => e.timeline.getTotalDuration());
	const fps = useEditor((e) => e.project.getActive().settings.fps);
	const [currentTime, setCurrentTime] = useState<MediaTime>(() =>
		editor.playback.getCurrentTime(),
	);

	useEffect(() => {
		const unsubscribeUpdate = editor.playback.onUpdate(setCurrentTime);
		const unsubscribeSeek = editor.playback.onSeek(setCurrentTime);
		return () => {
			unsubscribeUpdate();
			unsubscribeSeek();
		};
	}, [editor.playback]);

	return (
		<div className="flex items-center">
			<EditableTimecode
				time={currentTime}
				duration={totalDuration}
				format="HH:MM:SS:FF"
				fps={fps}
				onTimeChange={({ time }) => editor.playback.seek({ time })}
				className="text-center"
			/>
			<span className="text-muted-foreground px-2 font-mono text-xs">/</span>
			<span className="text-muted-foreground font-mono text-xs">
				{formatTimecode({
					time: totalDuration,
					format: "HH:MM:SS:FF",
					rate: fps,
				})}
			</span>
		</div>
	);
}

function CompareToggle() {
	const showOriginal = usePreviewStore((state) => state.showOriginal);
	const setShowOriginal = usePreviewStore((state) => state.setShowOriginal);

	return (
		<div className="flex items-center gap-1.5">
			<Button
				variant={showOriginal ? "secondary" : "ghost"}
				size="sm"
				aria-pressed={showOriginal}
				title="Show the original without effects"
				onClick={() => setShowOriginal({ value: !showOriginal })}
			>
				Compare
			</Button>
			{showOriginal && (
				<span className="text-muted-foreground text-xs">Original</span>
			)}
		</div>
	);
}

function SplitToggle() {
	const wipe = usePreviewStore((state) => state.wipe);
	const setWipe = usePreviewStore((state) => state.setWipe);
	const isSplit = wipe !== null;

	return (
		<Button
			variant={isSplit ? "secondary" : "ghost"}
			size="sm"
			aria-pressed={isSplit}
			title="Drag the line to compare before and after"
			onClick={() => setWipe({ value: isSplit ? null : WIPE_DEFAULT })}
		>
			Split
		</Button>
	);
}

function CanvasToolToggle() {
	const canvasTool = usePreviewStore((state) => state.canvasTool);
	const snapToAxis = usePreviewStore((state) => state.snapToAxis);
	const previewAxisTooltip = tooltipWithShortcut({
		label: "Preview axis",
		keys: ["shift+s"],
	});

	return (
		<TooltipProvider delayDuration={500}>
			<div className="flex items-center gap-1">
				<Tooltip>
					<TooltipTrigger asChild>
						<Button
							variant={canvasTool === "move" ? "secondary" : "ghost"}
							size="icon"
							aria-pressed={canvasTool === "move"}
							aria-label="Move (V)"
							onClick={() => invokeAction("canvas-tool-move")}
						>
							<HugeiconsIcon icon={CursorIcon} />
						</Button>
					</TooltipTrigger>
					<TooltipContent>Move (V)</TooltipContent>
				</Tooltip>
				<Tooltip>
					<TooltipTrigger asChild>
						<Button
							variant={canvasTool === "hand" ? "secondary" : "ghost"}
							size="icon"
							aria-pressed={canvasTool === "hand"}
							aria-label="Hand (H)"
							onClick={() => invokeAction("canvas-tool-hand")}
						>
							<HugeiconsIcon icon={HandGripIcon} />
						</Button>
					</TooltipTrigger>
					<TooltipContent>Hand (H)</TooltipContent>
				</Tooltip>
				<Tooltip>
					<TooltipTrigger asChild>
						<Button
							variant={snapToAxis ? "secondary" : "ghost"}
							size="icon"
							aria-pressed={snapToAxis}
							aria-label={previewAxisTooltip}
							onClick={() => invokeAction("toggle-preview-axis")}
						>
							<HugeiconsIcon icon={MagnetIcon} />
						</Button>
					</TooltipTrigger>
					<TooltipContent>{previewAxisTooltip}</TooltipContent>
				</Tooltip>
			</div>
		</TooltipProvider>
	);
}

function ZoomSelect() {
	const { isAtFit, zoomPercent, fitToScreen, setViewportPercent } =
		usePreviewViewport();

	const displayLabel = isAtFit ? "Fit" : `${zoomPercent}%`;

	const onValueChange = (value: string) => {
		if (value === "fit") {
			fitToScreen();
		} else {
			setViewportPercent({ percent: Number(value) });
		}
	};

	return (
		<Select
			value={isAtFit ? "fit" : String(zoomPercent)}
			onValueChange={onValueChange}
		>
			<SelectTrigger className="tabular-nums">{displayLabel}</SelectTrigger>
			<SelectContent>
				<SelectItem value="fit">Fit</SelectItem>
				<SelectSeparator />
				{PREVIEW_ZOOM_PRESETS.map((preset) => (
					<SelectItem key={preset} value={String(preset)}>
						{preset}%
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}

function PlayPauseButton() {
	const isPlaying = useEditor((e) => e.playback.getIsPlaying());

	return (
		<Button
			variant="text"
			size="icon"
			onClick={() => invokeAction("toggle-play")}
		>
			<HugeiconsIcon icon={isPlaying ? PauseIcon : PlayIcon} />
		</Button>
	);
}
