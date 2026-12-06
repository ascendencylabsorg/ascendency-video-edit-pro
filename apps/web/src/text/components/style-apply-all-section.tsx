"use client";

import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
	Section,
	SectionContent,
	SectionFields,
	SectionHeader,
	SectionTitle,
} from "@/components/section";
import { useEditor } from "@/editor/use-editor";
import { findTrackInSceneTracks, type TextElement } from "@/timeline";
import { textStyleToTrackUpdates } from "@/text/style-to-all";

function copiedLabel({ count }: { count: number }): string {
	return count === 1
		? "Style copied to 1 text clip"
		: `Style copied to ${count} text clips`;
}

export function StyleApplyAllSection({
	element,
	trackId,
}: {
	element: TextElement;
	trackId: string;
}) {
	const editor = useEditor();

	const applyStyleToAll = () => {
		const track = findTrackInSceneTracks({
			tracks: editor.scenes.getActiveScene().tracks,
			trackId,
		});
		if (!track) {
			return;
		}

		const updates = textStyleToTrackUpdates({
			track,
			sourceElementId: element.id,
		});
		if (updates.length === 0) {
			toast.info("Every text clip on this track already has this style");
			return;
		}

		// Every clip is patched in one command, so this is a single undo step.
		editor.timeline.updateElements({ updates });
		toast.success(copiedLabel({ count: updates.length }));
	};

	return (
		<Section sectionKey={`${element.id}:style-apply-all`}>
			<SectionHeader>
				<SectionTitle>Style</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<SectionFields>
					<Button
						type="button"
						variant="secondary"
						size="sm"
						onClick={applyStyleToAll}
					>
						Apply style to all text on this track
					</Button>
				</SectionFields>
			</SectionContent>
		</Section>
	);
}
