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
import { planRemoveSilencesForElement } from "@/audio-analysis/remove-silences-plan";
import { decodeAudioToFloat32 } from "@/media/audio";
import { RemoveSilencesCommand } from "@/commands/timeline/element/remove-silences";
import { hasMediaId } from "@/timeline/element-utils";
import type { AudioElement, VideoElement } from "@/timeline";

export function SilenceTools({
	element,
	trackId,
}: {
	element: AudioElement | VideoElement;
	trackId: string;
}) {
	const editor = useEditor();
	const [busy, setBusy] = useState(false);

	const run = async ({ ripple }: { ripple: boolean }) => {
		setBusy(true);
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

			const { samples, sampleRate } = await decodeAudioToFloat32({
				audioBlob: asset.file,
			});
			const plan = planRemoveSilencesForElement({
				samples,
				sampleRate,
				element,
				fps: editor.project.getActive().settings.fps,
			});
			if (plan.removedTicks === 0) {
				toast.info("No silences long enough to remove.");
				return;
			}

			editor.command.execute({
				command: new RemoveSilencesCommand({
					trackId,
					elementId: element.id,
					keep: plan.keep,
					ripple,
				}),
			});
			toast.success(
				`Removed ${(plan.removedTicks / 120_000).toFixed(1)} s of silence`,
			);
		} catch (error) {
			toast.error("Could not analyse this clip's audio.");
			console.error(error);
		} finally {
			setBusy(false);
		}
	};

	return (
		<Section collapsible sectionKey={`${element.id}:silences`}>
			<SectionHeader>
				<SectionTitle>Silences</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<SectionFields>
					<p className="text-muted-foreground text-xs">
						Finds pauses longer than half a second and cuts them out.
					</p>
					<div className="flex items-center gap-2">
						<Button
							variant="secondary"
							size="sm"
							disabled={busy}
							onClick={() => run({ ripple: false })}
						>
							{busy ? "Finding silences…" : "Remove silences"}
						</Button>
						<Button
							variant="ghost"
							size="sm"
							disabled={busy}
							onClick={() => run({ ripple: true })}
						>
							Remove and close gaps
						</Button>
					</div>
				</SectionFields>
			</SectionContent>
		</Section>
	);
}
