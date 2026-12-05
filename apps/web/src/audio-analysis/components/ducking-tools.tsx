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
	DEFAULT_ACTIVITY_OPTIONS,
	detectActivity,
} from "@/audio-analysis/activity";
import {
	planDuckingFromClips,
	type SpeechSource,
} from "@/audio-analysis/ducking";
import {
	clipTimingOf,
	speechCandidates,
} from "@/audio-analysis/ducking/speech-sources";
import { decodeAudioToFloat32 } from "@/media/audio";
import { ApplyDuckingCommand } from "@/commands/timeline/element/apply-ducking";
import { hasMediaId } from "@/timeline/element-utils";
import type { AudioElement, VideoElement } from "@/timeline";

export function DuckingTools({
	element,
	trackId,
}: {
	element: AudioElement | VideoElement;
	trackId: string;
}) {
	const editor = useEditor();
	const [busy, setBusy] = useState(false);

	const run = async () => {
		setBusy(true);
		try {
			const candidates = speechCandidates({
				tracks: editor.scenes.getActiveScene().tracks,
				musicTrackId: trackId,
				musicElementId: element.id,
			});
			if (candidates.length === 0) {
				toast.info("No other clips play under this one.");
				return;
			}

			const assets = editor.media.getAssets();
			const sources: SpeechSource[] = [];
			// One decode at a time: a long scene would otherwise hold every
			// clip's samples in memory at once.
			for (const candidate of candidates) {
				const candidateElement = candidate.element;
				const asset = hasMediaId(candidateElement)
					? assets.find(
							(candidateAsset) =>
								candidateAsset.id === candidateElement.mediaId,
						)
					: undefined;
				if (!asset || !asset.file) continue;

				const { samples, sampleRate } = await decodeAudioToFloat32({
					audioBlob: asset.file,
				});
				const activity = detectActivity({
					channels: [samples],
					sampleRate,
					options: DEFAULT_ACTIVITY_OPTIONS,
				});
				sources.push({
					clip: clipTimingOf({ element: candidateElement }),
					active: activity.active,
				});
			}

			const points = planDuckingFromClips({
				music: clipTimingOf({ element }),
				sources,
			});
			if (!points.some((point) => point.gainDb < 0)) {
				toast.info("No speech found under this clip.");
				return;
			}

			editor.command.execute({
				command: new ApplyDuckingCommand({
					trackId,
					elementId: element.id,
					points,
				}),
			});
			toast.success("Ducked under speech");
		} catch (error) {
			toast.error("Could not analyse the audio.");
			console.error(error);
		} finally {
			setBusy(false);
		}
	};

	return (
		<Section collapsible sectionKey={`${element.id}:ducking`}>
			<SectionHeader>
				<SectionTitle>Ducking</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<SectionFields>
					<p className="text-muted-foreground text-xs">
						Lowers this clip while someone is speaking in another clip.
					</p>
					<div className="flex items-center gap-2">
						<Button
							variant="secondary"
							size="sm"
							disabled={busy}
							onClick={() => void run()}
						>
							{busy ? "Listening for speech…" : "Duck under speech"}
						</Button>
					</div>
				</SectionFields>
			</SectionContent>
		</Section>
	);
}
