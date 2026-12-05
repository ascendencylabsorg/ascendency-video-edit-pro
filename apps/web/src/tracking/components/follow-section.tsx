"use client";

import { useState } from "react";
import { toast } from "sonner";
import { hasKeyframesForPath } from "@/animation";
import { Button } from "@/components/ui/button";
import {
	Section,
	SectionContent,
	SectionFields,
	SectionHeader,
	SectionTitle,
} from "@/components/section";
import { useEditor } from "@/editor/use-editor";
import { followObject, stopFollowing } from "@/tracking/follow-clip";
import { trackClipJob } from "@/timeline/clip-jobs";
import type { TextElement } from "@/timeline";

const POSITION_PATHS = ["transform.positionX", "transform.positionY"];

export function FollowSection({
	element,
	trackId,
}: {
	element: TextElement;
	trackId: string;
}) {
	const editor = useEditor();
	const [busy, setBusy] = useState(false);
	const [progress, setProgress] = useState(0);

	const following = POSITION_PATHS.some((propertyPath) =>
		hasKeyframesForPath({
			animations: element.animations,
			propertyPath,
		}),
	);

	const run = async () => {
		setBusy(true);
		setProgress(0);
		const job = trackClipJob({ elementId: element.id, label: "Following" });
		try {
			const result = await followObject({
				editor,
				element,
				trackId,
				onProgress: (fraction) => {
					setProgress(fraction);
					job.onProgress(fraction);
				},
			});
			if (!result) return;
			toast.success(`Followed the object for ${result.frames} frames`);
		} catch (error) {
			toast.error("Could not follow an object in this clip.");
			console.error(error);
		} finally {
			job.end();
			setBusy(false);
		}
	};

	const remove = () => {
		try {
			if (!stopFollowing({ editor, element, trackId })) {
				toast.info("This text is not following anything.");
				return;
			}
			toast.success("Stopped following");
		} catch (error) {
			toast.error("Could not stop following.");
			console.error(error);
		}
	};

	return (
		<Section collapsible sectionKey={`${element.id}:follow`}>
			<SectionHeader>
				<SectionTitle>Follow object</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<SectionFields>
					<p className="text-muted-foreground text-xs">
						Moves this text with an object in the video underneath it.
					</p>
					<div className="flex items-center gap-2">
						<Button
							variant="secondary"
							size="sm"
							disabled={busy}
							onClick={() => void run()}
						>
							{busy
								? `Tracking… ${Math.round(progress * 100)}%`
								: "Follow object"}
						</Button>
						{following && (
							<Button
								variant="ghost"
								size="sm"
								disabled={busy}
								onClick={remove}
							>
								Stop following
							</Button>
						)}
					</div>
				</SectionFields>
			</SectionContent>
		</Section>
	);
}
