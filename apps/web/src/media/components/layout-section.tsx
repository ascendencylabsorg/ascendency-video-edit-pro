"use client";

import { toast } from "sonner";
import { useEditor } from "@/editor/use-editor";
import { Button } from "@/components/ui/button";
import {
	Section,
	SectionContent,
	SectionFields,
	SectionHeader,
	SectionTitle,
} from "@/components/section";
import { BatchCommand, UpdateElementsCommand } from "@/commands";
import type { ImageElement, VideoElement } from "@/timeline";
import {
	layoutTransform,
	OVERLAY_LAYOUTS,
	type OverlayLayoutId,
} from "@/media/overlay-layouts";

/**
 * One-tap layouts for the selected clip: a tap fits the picture into a corner, a
 * half or the centre of the canvas. The position and scale land together in one
 * undo step, so a tap can be undone in one go.
 */
export function LayoutSection({
	element,
	trackId,
}: {
	element: VideoElement | ImageElement;
	trackId: string;
}) {
	const editor = useEditor();

	const apply = ({
		layoutId,
		label,
	}: {
		layoutId: OverlayLayoutId;
		label: string;
	}) => {
		const asset = editor.media
			.getAssets()
			.find((candidate) => candidate.id === element.mediaId);
		if (!asset?.width || !asset?.height) {
			toast.error("The media for this clip is not available.");
			return;
		}

		const transform = layoutTransform({
			layoutId,
			canvas: editor.project.getActive().settings.canvasSize,
			aspect: asset.width / asset.height,
		});

		editor.command.execute({
			command: new BatchCommand([
				new UpdateElementsCommand({
					updates: [
						{
							trackId,
							elementId: element.id,
							patch: {
								params: {
									...element.params,
									"transform.positionX": transform.positionX,
									"transform.positionY": transform.positionY,
									"transform.scaleX": transform.scaleX,
									"transform.scaleY": transform.scaleY,
								},
							},
						},
					],
				}),
			]),
		});
		toast.success(`Layout: ${label}`);
	};

	return (
		<Section collapsible sectionKey={`${element.id}:layout`}>
			<SectionHeader>
				<SectionTitle>Layout</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<SectionFields>
					<p className="text-muted-foreground text-xs">
						Fits the clip into a corner, a half or the centre of the canvas.
					</p>
					<div className="grid grid-cols-3 gap-1">
						{OVERLAY_LAYOUTS.map((layout) => (
							<Button
								key={layout.id}
								variant="secondary"
								size="sm"
								onClick={() =>
									apply({ layoutId: layout.id, label: layout.label })
								}
							>
								{layout.label}
							</Button>
						))}
					</div>
				</SectionFields>
			</SectionContent>
		</Section>
	);
}
