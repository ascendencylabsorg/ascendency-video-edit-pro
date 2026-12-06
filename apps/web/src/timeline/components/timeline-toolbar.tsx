import { useState } from "react";
import { useEditor } from "@/editor/use-editor";
import { useElementSelection } from "@/timeline/hooks/element/use-element-selection";
import {
	TooltipProvider,
	Tooltip,
	TooltipTrigger,
	TooltipContent,
} from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import {
	SplitButton,
	SplitButtonLeft,
	SplitButtonRight,
	SplitButtonSeparator,
} from "@/components/ui/split-button";
import { Slider } from "@/components/ui/slider";
import { TIMELINE_ZOOM_BUTTON_FACTOR } from "./interaction";
import { TIMELINE_ZOOM_MAX } from "@/timeline/scale";
import { sliderToZoom, zoomToSlider } from "@/timeline/zoom-utils";
import { ScenesView } from "@/components/editor/scenes-view";
import { type TActionWithOptionalArgs, invokeAction } from "@/actions";
import { tooltipWithShortcut } from "@/actions/shortcut-label";
import { useKeybindingsStore } from "@/actions/keybindings-store";
import {
	canToggleSourceAudio,
	getSourceAudioActionLabel,
	isSourceAudioSeparated,
} from "@/timeline/audio-separation";
import { hasMediaId } from "@/timeline";
import { cn } from "@/utils/ui";
import { useTimelineStore } from "@/timeline/timeline-store";
import {
	TOOLBAR_ITEM_ORDER,
	TOOLBAR_SEPARATOR_BEFORE,
	type ToolbarItemId,
	visibleToolbarItems,
} from "@/timeline/toolbar-items";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
	FREEZE_LENGTH_SECONDS,
	loadFreezeSeconds,
	saveFreezeSeconds,
} from "@/timeline/freeze-frame";
import {
	Bookmark02Icon,
	Delete02Icon,
	SnowIcon,
	ScissorIcon,
	MagnetIcon,
	SearchAddIcon,
	SearchMinusIcon,
	Copy01Icon,
	AlignLeftIcon,
	AlignRightIcon,
	Link02Icon,
	Layers01Icon,
	Chart03Icon,
	Unlink02Icon,
	Clock01Icon,
	ArrowRight01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { OcRippleIcon } from "@/components/icons";
import { GraphEditorPopover } from "./graph-editor/popover";
import { HistoryPopover } from "@/history/components/history-popover";
import { PopoverTrigger } from "@/components/ui/popover";
import { useGraphEditorController } from "./graph-editor/use-controller";

export function TimelineToolbar({
	zoomLevel,
	minZoom,
	setZoomLevel,
}: {
	zoomLevel: number;
	minZoom: number;
	setZoomLevel: ({ zoom }: { zoom: number }) => void;
}) {
	const handleZoom = ({ direction }: { direction: "in" | "out" }) => {
		const newZoomLevel =
			direction === "in"
				? Math.min(TIMELINE_ZOOM_MAX, zoomLevel * TIMELINE_ZOOM_BUTTON_FACTOR)
				: Math.max(minZoom, zoomLevel / TIMELINE_ZOOM_BUTTON_FACTOR);
		setZoomLevel({ zoom: newZoomLevel });
	};

	return (
		<ScrollArea className="scrollbar-hidden">
			<div className="flex h-10 items-center justify-between border-b px-2 py-1">
				<ToolbarLeftSection />

				<SceneSelector />

				<ToolbarRightSection
					zoomLevel={zoomLevel}
					minZoom={minZoom}
					onZoomChange={(zoom) => setZoomLevel({ zoom })}
					onZoom={handleZoom}
				/>
			</div>
		</ScrollArea>
	);
}

function FreezeLengthSelect() {
	const [seconds, setSeconds] = useState<number>(() => loadFreezeSeconds());

	const handleValueChange = ({ value }: { value: string }) => {
		const option = FREEZE_LENGTH_SECONDS.find(
			(candidate) => String(candidate) === value,
		);
		if (!option) {
			return;
		}
		setSeconds(option);
		saveFreezeSeconds({ seconds: option });
	};

	return (
		<Select
			value={String(seconds)}
			onValueChange={(value) => handleValueChange({ value })}
		>
			<SelectTrigger size="sm" aria-label="Freeze length">
				<SelectValue />
			</SelectTrigger>
			<SelectContent>
				{FREEZE_LENGTH_SECONDS.map((option) => (
					<SelectItem key={option} value={String(option)}>
						{`${option} s`}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}

function ToolbarLeftSection() {
	const editor = useEditor();
	const mediaAssets = useEditor((currentEditor) =>
		currentEditor.media.getAssets(),
	);
	const { selectedElements } = useElementSelection();
	const graphEditor = useGraphEditorController();
	const isCurrentlyBookmarked = useEditor((e) =>
		e.scenes.isBookmarked({ time: e.playback.getCurrentTime() }),
	);
	const selectedElement =
		selectedElements.length === 1
			? (editor.timeline.getElementsWithTracks({
					elements: selectedElements,
				})[0] ?? null)
			: null;
	const selectedMediaAsset = (() => {
		if (!selectedElement) {
			return null;
		}

		const { element } = selectedElement;
		if (!hasMediaId(element)) {
			return null;
		}

		return mediaAssets.find((asset) => asset.id === element.mediaId) ?? null;
	})();
	const canToggleSelectedSourceAudio =
		!!selectedElement &&
		canToggleSourceAudio(selectedElement.element, selectedMediaAsset);
	const sourceAudioLabel =
		selectedElement?.element.type === "video"
			? getSourceAudioActionLabel({
					element: selectedElement.element,
				})
			: "Extract audio";
	const isSelectedSourceAudioSeparated =
		selectedElement?.element.type === "video" &&
		isSourceAudioSeparated({
			element: selectedElement.element,
		});
	const visibleItemIds = visibleToolbarItems({
		selection: {
			count: selectedElements.length,
			type: selectedElement?.element.type,
		},
	});
	const visibleItemIdSet = new Set<ToolbarItemId>(visibleItemIds);
	const separatorIndex = TOOLBAR_ITEM_ORDER.indexOf(TOOLBAR_SEPARATOR_BEFORE);
	const showSeparator =
		TOOLBAR_ITEM_ORDER.slice(0, separatorIndex).some((itemId) =>
			visibleItemIdSet.has(itemId),
		) &&
		TOOLBAR_ITEM_ORDER.slice(separatorIndex).some((itemId) =>
			visibleItemIdSet.has(itemId),
		);

	const handleAction = ({
		action,
		event,
	}: {
		action: TActionWithOptionalArgs;
		event: React.MouseEvent;
	}) => {
		event.stopPropagation();
		invokeAction(action);
	};

	return (
		<div className="flex items-center gap-1">
			<TooltipProvider delayDuration={500}>
				{visibleItemIdSet.has("split") && (
					<ToolbarButton
						icon={<HugeiconsIcon icon={ScissorIcon} />}
						tooltip="Split element"
						action="split"
						onClick={({ event }) => handleAction({ action: "split", event })}
					/>
				)}

				{visibleItemIdSet.has("split-left") && (
					<ToolbarButton
						icon={<HugeiconsIcon icon={AlignLeftIcon} />}
						tooltip="Split left"
						action="split-left"
						onClick={({ event }) =>
							handleAction({ action: "split-left", event })
						}
					/>
				)}

				{visibleItemIdSet.has("split-right") && (
					<ToolbarButton
						icon={<HugeiconsIcon icon={AlignRightIcon} />}
						tooltip="Split right"
						action="split-right"
						onClick={({ event }) =>
							handleAction({ action: "split-right", event })
						}
					/>
				)}

				{visibleItemIdSet.has("toggle-source-audio") && (
					<ToolbarButton
						icon={
							<HugeiconsIcon
								icon={
									isSelectedSourceAudioSeparated ? Unlink02Icon : Link02Icon
								}
							/>
						}
						tooltip={sourceAudioLabel}
						disabled={!canToggleSelectedSourceAudio}
						onClick={({ event }) =>
							handleAction({ action: "toggle-source-audio", event })
						}
					/>
				)}

				{visibleItemIdSet.has("duplicate-selected") && (
					<ToolbarButton
						icon={<HugeiconsIcon icon={Copy01Icon} />}
						tooltip="Duplicate element"
						action="duplicate-selected"
						onClick={({ event }) =>
							handleAction({ action: "duplicate-selected", event })
						}
					/>
				)}

				{visibleItemIdSet.has("freeze-frame") && (
					<>
						<ToolbarButton
							icon={<HugeiconsIcon icon={SnowIcon} />}
							tooltip="Freeze frame"
							action="freeze-frame"
							onClick={({ event }) =>
								handleAction({ action: "freeze-frame", event })
							}
						/>
						<ToolbarButton
							icon={<HugeiconsIcon icon={ArrowRight01Icon} />}
							tooltip="Extend: hold the last frame"
							action="extend-shot"
							onClick={({ event }) =>
								handleAction({ action: "extend-shot", event })
							}
						/>
						<FreezeLengthSelect />
					</>
				)}

				{visibleItemIdSet.has("delete-selected") && (
					<ToolbarButton
						icon={<HugeiconsIcon icon={Delete02Icon} />}
						tooltip="Delete element"
						action="delete-selected"
						onClick={({ event }) =>
							handleAction({ action: "delete-selected", event })
						}
					/>
				)}

				{showSeparator && <div className="bg-border mx-1 h-6 w-px" />}

				{visibleItemIdSet.has("toggle-bookmark") && (
					<Tooltip>
						<ToolbarButton
							icon={<HugeiconsIcon icon={Bookmark02Icon} />}
							isActive={isCurrentlyBookmarked}
							tooltip={
								isCurrentlyBookmarked ? "Remove bookmark" : "Add bookmark"
							}
							action="toggle-bookmark"
							onClick={({ event }) =>
								handleAction({ action: "toggle-bookmark", event })
							}
						/>
					</Tooltip>
				)}

				{visibleItemIdSet.has("graph-editor") && (
					<GraphEditorPopover
						open={graphEditor.open}
						onOpenChange={graphEditor.onOpenChange}
						value={
							graphEditor.state.status === "ready"
								? graphEditor.state.cubicBezier
								: null
						}
						message={graphEditor.state.message}
						componentOptions={graphEditor.state.componentOptions}
						activeComponentKey={graphEditor.state.activeComponentKey}
						onActiveComponentKeyChange={graphEditor.onActiveComponentKeyChange}
						onPreviewValue={graphEditor.onPreviewValue}
						onCommitValue={graphEditor.onCommitValue}
						onCancelPreview={graphEditor.onCancelPreview}
					>
						<ToolbarButton
							icon={<HugeiconsIcon icon={Chart03Icon} />}
							tooltip={graphEditor.tooltip}
							disabled={!graphEditor.canOpen}
							buttonWrapper={(button) =>
								graphEditor.canOpen ? (
									<PopoverTrigger asChild>{button}</PopoverTrigger>
								) : (
									button
								)
							}
						/>
					</GraphEditorPopover>
				)}

				{visibleItemIdSet.has("history") && (
					<HistoryPopover>
						<ToolbarButton
							icon={<HugeiconsIcon icon={Clock01Icon} />}
							tooltip="History"
							buttonWrapper={(button) => (
								<PopoverTrigger asChild>{button}</PopoverTrigger>
							)}
						/>
					</HistoryPopover>
				)}
			</TooltipProvider>
		</div>
	);
}

function SceneSelector() {
	const editor = useEditor();
	const currentScene = editor.scenes.getActiveScene();

	return (
		<div>
			<SplitButton className="border-foreground/10 border">
				<SplitButtonLeft>{currentScene?.name || "No Scene"}</SplitButtonLeft>
				<SplitButtonSeparator />
				<ScenesView>
					<SplitButtonRight onClick={() => {}}>
						<HugeiconsIcon icon={Layers01Icon} className="size-4" />
					</SplitButtonRight>
				</ScenesView>
			</SplitButton>
		</div>
	);
}

function ToolbarRightSection({
	zoomLevel,
	minZoom,
	onZoomChange,
	onZoom,
}: {
	zoomLevel: number;
	minZoom: number;
	onZoomChange: (zoom: number) => void;
	onZoom: (options: { direction: "in" | "out" }) => void;
}) {
	const snappingEnabled = useTimelineStore((s) => s.snappingEnabled);
	const rippleEditingEnabled = useTimelineStore((s) => s.rippleEditingEnabled);
	const toggleSnapping = useTimelineStore((s) => s.toggleSnapping);
	const toggleRippleEditing = useTimelineStore((s) => s.toggleRippleEditing);

	return (
		<div className="flex items-center gap-1">
			<TooltipProvider delayDuration={500}>
				<ToolbarButton
					icon={<HugeiconsIcon icon={MagnetIcon} />}
					isActive={snappingEnabled}
					tooltip="Auto snapping"
					action="toggle-snapping"
					onClick={() => toggleSnapping()}
				/>

				<ToolbarButton
					icon={<OcRippleIcon size={24} className="scale-110" />}
					isActive={rippleEditingEnabled}
					tooltip="Ripple editing"
					action="toggle-ripple-editing"
					onClick={() => toggleRippleEditing()}
				/>
			</TooltipProvider>

			<div className="bg-border mx-1 h-6 w-px" />

			<div className="flex items-center gap-1">
				<Button
					variant="text"
					size="icon"
					onClick={() => onZoom({ direction: "out" })}
				>
					<HugeiconsIcon icon={SearchMinusIcon} />
				</Button>
				<Slider
					className="w-28"
					value={[zoomToSlider({ zoomLevel, minZoom })]}
					onValueChange={(values) =>
						onZoomChange(sliderToZoom({ sliderPosition: values[0], minZoom }))
					}
					min={0}
					max={1}
					step={0.005}
				/>
				<Button
					variant="text"
					size="icon"
					onClick={() => onZoom({ direction: "in" })}
				>
					<HugeiconsIcon icon={SearchAddIcon} />
				</Button>
			</div>
		</div>
	);
}

function ToolbarButton({
	icon,
	tooltip,
	action,
	onClick,
	disabled,
	isActive,
	buttonWrapper,
}: {
	icon: React.ReactNode;
	tooltip: string;
	action?: TActionWithOptionalArgs;
	onClick?: ({ event }: { event: React.MouseEvent }) => void;
	disabled?: boolean;
	isActive?: boolean;
	buttonWrapper?: (button: React.ReactElement) => React.ReactElement;
}) {
	const getKeybindingsForAction = useKeybindingsStore(
		(s) => s.getKeybindingsForAction,
	);
	const tooltipLabel = action
		? tooltipWithShortcut({
				label: tooltip,
				keys: getKeybindingsForAction(action),
			})
		: tooltip;

	const button = (
		<Button
			variant={isActive ? "secondary" : "text"}
			size="icon"
			disabled={disabled}
			onClick={onClick ? (event) => onClick({ event }) : undefined}
			className={cn(
				"rounded-sm",
				disabled ? "cursor-not-allowed opacity-50" : "",
			)}
		>
			{icon}
		</Button>
	);
	const trigger = disabled ? (
		<span className="inline-flex">{button}</span>
	) : buttonWrapper ? (
		buttonWrapper(button)
	) : (
		button
	);

	return (
		<Tooltip delayDuration={200}>
			<TooltipTrigger asChild>{trigger}</TooltipTrigger>
			<TooltipContent>{tooltipLabel}</TooltipContent>
		</Tooltip>
	);
}
