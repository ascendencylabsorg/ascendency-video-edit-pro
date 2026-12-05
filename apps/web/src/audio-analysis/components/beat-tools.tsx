"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useEditor } from "@/editor/use-editor";
import { Button } from "@/components/ui/button";
import {
	Section,
	SectionContent,
	SectionField,
	SectionFields,
	SectionHeader,
	SectionTitle,
} from "@/components/section";
import {
	beatPlanForElement,
	describeTempo,
} from "@/audio-analysis/beat-actions";
import { detectBeats, type BeatAnalysis } from "@/audio-analysis/detect";
import { decodeAudioToFloat32 } from "@/media/audio";
import type { BeatEvery } from "@/timeline/bookmarks/beat-bookmarks";
import { AddBeatBookmarksCommand } from "@/commands/scene/add-beat-bookmarks";
import { CutOnBeatsCommand } from "@/commands/timeline/element/cut-on-beats";
import { hasMediaId } from "@/timeline/element-utils";
import type { AudioElement, VideoElement } from "@/timeline";

// Analysing is the slow part, so one result per clip is shared by both buttons
// and survives the section being collapsed and reopened.
const analysisCache = new Map<string, BeatAnalysis>();

const EVERY_CHOICES: { value: BeatEvery; label: string }[] = [
	{ value: 1, label: "Beat" },
	{ value: 2, label: "2 beats" },
	{ value: 4, label: "Bar" },
];

export function BeatTools({
	element,
	trackId,
}: {
	element: AudioElement | VideoElement;
	trackId: string;
}) {
	const editor = useEditor();
	const [every, setEvery] = useState<BeatEvery>(1);
	const [busy, setBusy] = useState(false);
	const [tempo, setTempo] = useState<string | null>(null);

	const analyse = async (): Promise<BeatAnalysis | null> => {
		const cached = analysisCache.get(element.id);
		if (cached) {
			setTempo(describeTempo(cached));
			return cached;
		}

		const asset = hasMediaId(element)
			? editor.media
					.getAssets()
					.find((candidate) => candidate.id === element.mediaId)
			: undefined;
		if (!asset || !asset.file) {
			toast.error("The media for this clip is not available.");
			return null;
		}

		const { samples, sampleRate } = await decodeAudioToFloat32({
			audioBlob: asset.file,
		});
		const analysis = detectBeats({ samples, sampleRate });
		analysisCache.set(element.id, analysis);
		setTempo(describeTempo(analysis));
		return analysis;
	};

	const run = async ({ cut }: { cut: boolean }) => {
		setBusy(true);
		try {
			const analysis = await analyse();
			if (!analysis) return;

			const plan = beatPlanForElement({
				beats: analysis.beats,
				element,
				every,
				fps: editor.project.getActive().settings.fps,
			});

			if (cut) {
				if (plan.cutTimes.length === 0) {
					toast.info("No beats far enough apart to cut on.");
					return;
				}

				editor.command.execute({
					command: new CutOnBeatsCommand({
						trackId,
						elementId: element.id,
						cuts: plan.cutTimes,
					}),
				});
				toast.success(`Cut into ${plan.cutTimes.length + 1} pieces`);
				return;
			}

			if (plan.markTimes.length === 0) {
				toast.info("No beats found in this clip.");
				return;
			}

			editor.command.execute({
				command: new AddBeatBookmarksCommand({ times: plan.markTimes }),
			});
			toast.success(`Marked ${plan.markTimes.length} beats`);
		} catch (error) {
			toast.error("Could not analyse this clip's audio.");
			console.error(error);
		} finally {
			setBusy(false);
		}
	};

	return (
		<Section collapsible sectionKey={`${element.id}:beats`}>
			<SectionHeader>
				<SectionTitle>Beats</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<SectionFields>
					{tempo && <p className="text-muted-foreground text-xs">{tempo}</p>}
					<SectionField label="Every">
						<div className="flex flex-wrap gap-1">
							{EVERY_CHOICES.map((choice) => (
								<Button
									key={choice.value}
									variant={every === choice.value ? "secondary" : "ghost"}
									size="sm"
									disabled={busy}
									onClick={() => setEvery(choice.value)}
								>
									{choice.label}
								</Button>
							))}
						</div>
					</SectionField>
					<div className="flex items-center gap-2">
						<Button
							variant="secondary"
							size="sm"
							disabled={busy}
							onClick={() => void run({ cut: false })}
						>
							{busy ? "Finding the beat…" : "Mark beats"}
						</Button>
						<Button
							variant="ghost"
							size="sm"
							disabled={busy}
							onClick={() => void run({ cut: true })}
						>
							Cut on beats
						</Button>
					</div>
				</SectionFields>
			</SectionContent>
		</Section>
	);
}
