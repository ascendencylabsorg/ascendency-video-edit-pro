"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { useEditor } from "@/editor/use-editor";
import { Button } from "@/components/ui/button";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import {
	Section,
	SectionContent,
	SectionField,
	SectionFields,
	SectionHeader,
	SectionTitle,
} from "@/components/section";
import type { ImageElement, VideoElement } from "@/timeline";
import { estimateDepth } from "@/services/depth/depth-estimator";
import { DEPTH_MAPS, depthToRgba, type DepthMapId } from "@/depth/colour-maps";
import {
	addImageToProject,
	encodePngFile,
	readClipPicture,
} from "@/upscale/components/upscale-section";

/** "photo.jpg" becomes "photo depth.png". */
function depthName({ name }: { name: string }): string {
	const dot = name.lastIndexOf(".");
	const base = dot > 0 ? name.slice(0, dot) : name;
	return `${base} depth.png`;
}

export function DepthMapSection({
	element,
}: {
	element: ImageElement | VideoElement;
	trackId: string;
}) {
	const editor = useEditor();
	const [map, setMap] = useState<DepthMapId>("grey");
	const [busy, setBusy] = useState(false);
	const abortRef = useRef<AbortController | null>(null);

	const run = async () => {
		setBusy(true);
		const controller = new AbortController();
		abortRef.current = controller;

		try {
			const asset = editor.media
				.getAssets()
				.find((candidate) => candidate.id === element.mediaId);
			if (!asset) {
				toast.error("The media for this clip is not available.");
				return;
			}
			const project = editor.project.getActive();
			const playhead = editor.playback.getCurrentTime();

			const picture = await readClipPicture({
				file: asset.file,
				element,
				playhead,
				signal: controller.signal,
			});
			const depth = await estimateDepth({
				image: picture,
				signal: controller.signal,
			});
			const rgba = depthToRgba({
				values: depth.values,
				width: depth.width,
				height: depth.height,
				map,
			});
			const name = depthName({ name: asset.name });
			const file = await encodePngFile({
				image: new ImageData(rgba, depth.width, depth.height),
				name,
			});

			const added = await addImageToProject({
				editor,
				projectId: project.metadata.id,
				element,
				playhead,
				file,
				name,
			});
			if (!added) {
				toast.error("The depth map could not be added.");
				return;
			}

			toast.success("Depth map added");
		} catch (error) {
			if (error instanceof DOMException && error.name === "AbortError") {
				toast.info("Depth map cancelled.");
				return;
			}
			toast.error(error instanceof Error ? error.message : "Depth map failed.");
		} finally {
			abortRef.current = null;
			setBusy(false);
		}
	};

	const isImage = element.type === "image";

	return (
		<Section collapsible sectionKey={`${element.id}:depth-map`}>
			<SectionHeader>
				<SectionTitle>Depth map</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<SectionFields>
					<p className="text-muted-foreground text-xs">
						{isImage
							? "Estimates how far away each part of this image is and adds it as a new picture on a track above. Works up to 2048 px."
							: "Grabs the frame under the playhead, estimates its depth and adds it as a new picture on a track above."}
					</p>
					<SectionField label="Map">
						<Select
							value={map}
							onValueChange={(value) => {
								const option = DEPTH_MAPS.find(
									(candidate) => candidate.id === value,
								);
								if (option) setMap(option.id);
							}}
						>
							<SelectTrigger className="w-full">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{DEPTH_MAPS.map((option) => (
									<SelectItem key={option.id} value={option.id}>
										{option.label}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</SectionField>
					<div className="flex items-center gap-2">
						<Button
							variant="secondary"
							size="sm"
							disabled={busy}
							onClick={() => void run()}
						>
							{busy ? "Working…" : "Make depth map"}
						</Button>
						{busy && (
							<Button
								variant="ghost"
								size="sm"
								onClick={() => abortRef.current?.abort()}
							>
								Cancel
							</Button>
						)}
					</div>
				</SectionFields>
			</SectionContent>
		</Section>
	);
}
