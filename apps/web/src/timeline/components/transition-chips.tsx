"use client";

import { ArrowRightDoubleIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
	CHIP_HEIGHT_PX,
	chipLayout,
	transitionWindows,
} from "@/transitions";
import { useElementSelection } from "@/timeline/hooks/element/use-element-selection";
import { timelineTimeToPixels } from "@/timeline/pixel-utils";
import type { VideoTrack } from "@/timeline";

interface TransitionChipsProps {
	track: VideoTrack;
	zoomLevel: number;
}

export function TransitionChips({ track, zoomLevel }: TransitionChipsProps) {
	const { selectElement } = useElementSelection();
	const windows = transitionWindows(track.elements);
	const toPx = (time: number) =>
		timelineTimeToPixels({ time, zoomLevel });

	return (
		<>
			{windows.map((window) => {
				const layout = chipLayout(window, zoomLevel, toPx);
				const seconds = ((window.end - window.start) / 120_000).toFixed(1);
				const label = `Transition between clips, ${seconds} seconds`;

				return (
					<button
						key={window.fromId}
						type="button"
						className="bg-foreground text-background absolute top-1/2 flex -translate-y-1/2 items-center justify-center rounded-sm shadow-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
						style={{
							left: layout.left,
							width: layout.width,
							height: CHIP_HEIGHT_PX,
						}}
						aria-label={label}
						title={label}
						onMouseDown={(event) => {
							event.stopPropagation();
						}}
						onClick={(event) => {
							event.stopPropagation();
							selectElement({ trackId: track.id, elementId: window.fromId });
						}}
					>
						<HugeiconsIcon icon={ArrowRightDoubleIcon} size={12} />
					</button>
				);
			})}
		</>
	);
}
