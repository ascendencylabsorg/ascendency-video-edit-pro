"use client";

import { useState } from "react";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { Clock01Icon } from "@hugeicons/core-free-icons";
import { useEditor } from "@/editor/use-editor";
import { Button } from "@/components/ui/button";
import { NumberField } from "@/components/ui/number-field";
import {
	Section,
	SectionContent,
	SectionField,
	SectionFields,
	SectionHeader,
	SectionTitle,
} from "@/components/section";
import { usePropertyDraft } from "@/components/editor/panels/properties/hooks/use-property-draft";
import { ApplyAudioFadeCommand } from "@/commands/timeline/element/apply-audio-fade";
import { BatchCommand } from "@/commands";
import { findTrackInSceneTracks } from "@/timeline/track-element-update";
import { fadeTargetIds } from "@/audio-analysis/fades/fade-targets";
import { FADE_SHAPES, type FadeShape } from "@/audio-analysis/fades/curves";
import {
	FADE_LENGTHS,
	FADE_SHAPE_LABELS,
	clampFadeInput,
	fadeLengthSeconds,
	parseFadeInput,
} from "@/audio-analysis/fades/fade-form";
import type { AudioElement, VideoElement } from "@/timeline";
import { TICKS_PER_SECOND } from "@/wasm";

export function FadeTools({
	element,
	trackId,
}: {
	element: AudioElement | VideoElement;
	trackId: string;
}) {
	const editor = useEditor();
	const [inSeconds, setInSeconds] = useState(0.5);
	const [outSeconds, setOutSeconds] = useState(0.5);
	const [shape, setShape] = useState<FadeShape>("equal-power");

	const durationSeconds = element.duration / TICKS_PER_SECOND;
	const maxIn = clampFadeInput({
		value: durationSeconds - outSeconds,
		other: 0,
		durationSeconds,
	});
	const maxOut = clampFadeInput({
		value: durationSeconds - inSeconds,
		other: 0,
		durationSeconds,
	});

	const inDraft = usePropertyDraft<number>({
		displayValue: inSeconds.toFixed(2),
		parse: (input) => {
			const parsed = parseFadeInput({ text: input });
			if (parsed === null) return null;
			return clampFadeInput({
				value: parsed,
				other: outSeconds,
				durationSeconds,
			});
		},
		onPreview: setInSeconds,
		onCommit: () => {},
	});

	const outDraft = usePropertyDraft<number>({
		displayValue: outSeconds.toFixed(2),
		parse: (input) => {
			const parsed = parseFadeInput({ text: input });
			if (parsed === null) return null;
			return clampFadeInput({
				value: parsed,
				other: inSeconds,
				durationSeconds,
			});
		},
		onPreview: setOutSeconds,
		onCommit: () => {},
	});

	const apply = () => {
		try {
			editor.command.execute({
				command: new ApplyAudioFadeCommand({
					trackId,
					elementId: element.id,
					inSeconds,
					outSeconds,
					shape,
				}),
			});
			toast.success("Fades applied");
		} catch (error) {
			toast.error("Could not apply the fades.");
			console.error(error);
		}
	};

	const applyToTrack = () => {
		try {
			const track = findTrackInSceneTracks({
				tracks: editor.scenes.getActiveScene().tracks,
				trackId,
			});
			const ids = fadeTargetIds({ elements: track?.elements ?? [] });
			if (ids.length === 0) {
				toast.info("No clips with sound on this track.");
				return;
			}

			editor.command.execute({
				command: new BatchCommand(
					ids.map(
						(elementId) =>
							new ApplyAudioFadeCommand({
								trackId,
								elementId,
								inSeconds,
								outSeconds,
								shape,
							}),
					),
				),
			});
			toast.success(
				`Fades applied to ${ids.length} clip${ids.length === 1 ? "" : "s"}`,
			);
		} catch (error) {
			toast.error("Could not apply the fades.");
			console.error(error);
		}
	};

	return (
		<Section collapsible sectionKey={`${element.id}:fades`}>
			<SectionHeader>
				<SectionTitle>Fades</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<SectionFields>
					<SectionField label="Length">
						<div className="flex flex-wrap gap-1">
							{FADE_LENGTHS.map((option) => {
								const value = fadeLengthSeconds({
									seconds: option.seconds,
									durationSeconds,
								});
								return (
									<Button
										key={option.id}
										variant={
											inSeconds === value && outSeconds === value
												? "secondary"
												: "ghost"
										}
										size="sm"
										onClick={() => {
											setInSeconds(value);
											setOutSeconds(value);
										}}
									>
										{option.label}
									</Button>
								);
							})}
						</div>
					</SectionField>
					<SectionField label="Fade in">
						<NumberField
							icon={<HugeiconsIcon icon={Clock01Icon} />}
							value={inDraft.displayValue}
							suffix="s"
							scrubRanges={[{ from: 0, to: maxIn, pixelsPerUnit: 80 }]}
							scrubClamp={{ min: 0, max: maxIn }}
							onFocus={inDraft.onFocus}
							onChange={inDraft.onChange}
							onBlur={inDraft.onBlur}
							onScrub={inDraft.scrubTo}
							onScrubEnd={inDraft.commitScrub}
						/>
					</SectionField>
					<SectionField label="Fade out">
						<NumberField
							icon={<HugeiconsIcon icon={Clock01Icon} />}
							value={outDraft.displayValue}
							suffix="s"
							scrubRanges={[{ from: 0, to: maxOut, pixelsPerUnit: 80 }]}
							scrubClamp={{ min: 0, max: maxOut }}
							onFocus={outDraft.onFocus}
							onChange={outDraft.onChange}
							onBlur={outDraft.onBlur}
							onScrub={outDraft.scrubTo}
							onScrubEnd={outDraft.commitScrub}
						/>
					</SectionField>
					<SectionField label="Curve">
						<div className="flex flex-wrap gap-1">
							{FADE_SHAPES.map((option) => (
								<Button
									key={option}
									variant={shape === option ? "secondary" : "ghost"}
									size="sm"
									onClick={() => setShape(option)}
								>
									{FADE_SHAPE_LABELS[option]}
								</Button>
							))}
						</div>
					</SectionField>
					<div className="flex items-center gap-2">
						<Button variant="secondary" size="sm" onClick={apply}>
							Apply fades
						</Button>
						<Button variant="ghost" size="sm" onClick={applyToTrack}>
							Apply to every clip on this track
						</Button>
					</div>
				</SectionFields>
			</SectionContent>
		</Section>
	);
}
