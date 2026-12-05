"use client";

import { useState } from "react";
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
import { findSceneCuts, loadVideoElement } from "@/media-index/analyse-video";
import { sampleSize } from "@/media-index/sample-times";
import { videoFrameSource } from "@/media-index/sample-frames";
import { SplitAtCutsCommand } from "@/commands/timeline/element/split-at-cuts";
import { hasMediaId } from "@/timeline/element-utils";
import type { VideoElement } from "@/timeline";

export function ScenesTab({
	element,
	trackId,
}: {
	element: VideoElement;
	trackId: string;
}) {
	const editor = useEditor();
	const [busy, setBusy] = useState(false);
	const [progress, setProgress] = useState(0);

	const run = async () => {
		setBusy(true);
		setProgress(0);
		try {
			const asset = hasMediaId(element)
				? editor.media
						.getAssets()
						.find((candidate) => candidate.id === element.mediaId)
				: undefined;
			if (!asset || !asset.file) {
				toast.error("The media for this clip is not available.");
				return;
			}

			const { video, dispose } = await loadVideoElement({ file: asset.file });
			try {
				const size = sampleSize({
					videoWidth: video.videoWidth,
					videoHeight: video.videoHeight,
				});
				const source = videoFrameSource({ video, ...size });
				const cuts = await findSceneCuts({
					source,
					duration: video.duration,
					videoWidth: video.videoWidth,
					videoHeight: video.videoHeight,
					onProgress: setProgress,
				});
				if (cuts.length === 0) {
					toast.info("No shot changes found.");
					return;
				}

				const command = new SplitAtCutsCommand({
					trackId,
					elementId: element.id,
					cutSeconds: cuts.map((cut) => cut.time),
					fps: editor.project.getActive().settings.fps,
				});
				editor.command.execute({ command });
				toast.success(`Split into ${command.getPieceIds().length} shots`);
			} finally {
				dispose();
			}
		} catch (error) {
			toast.error("Could not analyse this video.");
			console.error(error);
		} finally {
			setBusy(false);
		}
	};

	return (
		<Section collapsible sectionKey={`${element.id}:scene-cuts`}>
			<SectionHeader>
				<SectionTitle>Shot changes</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<SectionFields>
					<p className="text-muted-foreground text-xs">
						Finds where the shot changes and cuts the clip there.
					</p>
					<div className="flex items-center gap-2">
						<Button
							variant="secondary"
							size="sm"
							disabled={busy}
							onClick={() => void run()}
						>
							{busy
								? `Looking… ${Math.round(progress * 100)}%`
								: "Split at shot changes"}
						</Button>
					</div>
				</SectionFields>
			</SectionContent>
		</Section>
	);
}
