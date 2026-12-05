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
import {
	deflickerClip,
	hasDeflickerFix,
	removeDeflicker,
} from "@/deflicker/deflicker-clip";
import { trackClipJob } from "@/timeline/clip-jobs";
import type { VideoElement } from "@/timeline";

export function DeflickerSection({
	element,
	trackId,
}: {
	element: VideoElement;
	trackId: string;
}) {
	const editor = useEditor();
	const [busy, setBusy] = useState(false);
	const [progress, setProgress] = useState(0);
	const hasFix = hasDeflickerFix({ element });

	const run = async () => {
		setBusy(true);
		setProgress(0);
		const job = trackClipJob({
			elementId: element.id,
			label: "Removing flicker",
		});
		try {
			const result = await deflickerClip({
				editor,
				element,
				trackId,
				onProgress: (fraction) => {
					setProgress(fraction);
					job.onProgress(fraction);
				},
			});
			if (!result.applied) {
				toast.info("No flicker found in this clip.");
				return;
			}
			toast.success(`Flicker removed (${result.corrections ?? 0} corrections)`);
		} catch (error) {
			toast.error("Could not remove flicker from this clip.");
			console.error(error);
		} finally {
			job.end();
			setBusy(false);
		}
	};

	const remove = () => {
		try {
			if (!removeDeflicker({ editor, element, trackId })) {
				toast.info("This clip has no flicker fix.");
				return;
			}
			toast.success("Removed flicker fix");
		} catch (error) {
			toast.error("Could not remove flicker fix.");
			console.error(error);
		}
	};

	return (
		<Section collapsible sectionKey={`${element.id}:deflicker`}>
			<SectionHeader>
				<SectionTitle>Remove flicker</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<SectionFields>
					<p className="text-muted-foreground text-xs">
						Measures the brightness of each frame and evens out flicker across
						the clip.
					</p>
					<div className="flex items-center gap-2">
						<Button
							variant="secondary"
							size="sm"
							disabled={busy}
							onClick={() => void run()}
						>
							{busy
								? `Checking... ${Math.round(progress * 100)}%`
								: "Remove flicker"}
						</Button>
						{hasFix && (
							<Button
								variant="ghost"
								size="sm"
								disabled={busy}
								onClick={remove}
							>
								Undo flicker fix
							</Button>
						)}
					</div>
				</SectionFields>
			</SectionContent>
		</Section>
	);
}
