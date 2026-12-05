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
	PEAK_FIX_MIN_VOLUME_DB,
	TRUE_PEAK_LIMIT_DB,
	integratedLoudness,
	peakFixVolumeDb,
	playedPeakDb,
	truePeakDb,
} from "@/audio-analysis/loudness";
import {
	UNITY_VOLUME_DB,
	planLoudnessNormalization,
	resetVolumeChange,
	resetVolumeChanges,
} from "@/audio-analysis/loudness/normalize";
import {
	LOUDNESS_TARGETS,
	describeChange,
	formatLufs,
	type LoudnessTargetId,
} from "@/audio-analysis/loudness/targets";
import { NormalizeLoudnessCommand } from "@/commands/timeline/element/normalize-loudness";
import { fadeTargetIds } from "@/audio-analysis/fades/fade-targets";
import { createAudioContext } from "@/media/audio";
import { hasMediaId } from "@/timeline/element-utils";
import { findTrackInSceneTracks } from "@/timeline/track-element-update";
import type { AudioElement, VideoElement } from "@/timeline";

type MeasuredLoudness = { lufs: number; truePeakDb: number };

const measuredLoudnessCache = new Map<string, MeasuredLoudness>();

// Loudness needs the original channel layout, so decode here instead of using
// the mono mix-down helper the other tools share.
async function measureLoudness({
	file,
}: {
	file: File;
}): Promise<MeasuredLoudness> {
	const audioContext = createAudioContext();
	try {
		const arrayBuffer = await file.arrayBuffer();
		const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
		const channels = Array.from(
			{ length: audioBuffer.numberOfChannels },
			(_, index) => audioBuffer.getChannelData(index),
		);
		return {
			lufs: integratedLoudness({
				channels,
				sampleRate: audioBuffer.sampleRate,
			}),
			truePeakDb: truePeakDb({ channels }),
		};
	} finally {
		await audioContext.close();
	}
}

export function LoudnessTools({
	element,
	trackId,
}: {
	element: AudioElement | VideoElement;
	trackId: string;
}) {
	const editor = useEditor();
	const [target, setTarget] = useState<LoudnessTargetId>("social");
	const [busy, setBusy] = useState(false);
	const [measured, setMeasured] = useState<MeasuredLoudness | null>(
		() => measuredLoudnessCache.get(element.id) ?? null,
	);
	// The measurement is of the source file; the clip's own volume rides on top.
	const volumeDb =
		typeof element.params.volume === "number" ? element.params.volume : 0;
	const playedPeak =
		measured === null
			? null
			: playedPeakDb({ sourcePeakDb: measured.truePeakDb, volumeDb });

	const run = async () => {
		setBusy(true);
		try {
			let loudness = measuredLoudnessCache.get(element.id);
			if (loudness === undefined) {
				const asset = hasMediaId(element)
					? editor.media
							.getAssets()
							.find((candidate) => candidate.id === element.mediaId)
					: undefined;
				if (!asset || !asset.file) {
					toast.error("The media for this clip is not available.");
					return;
				}

				loudness = await measureLoudness({ file: asset.file });
				measuredLoudnessCache.set(element.id, loudness);
			}
			setMeasured(loudness);

			const targetLufs =
				LOUDNESS_TARGETS.find((option) => option.id === target)?.lufs ??
				LOUDNESS_TARGETS[0].lufs;
			const { changes, warnings } = planLoudnessNormalization({
				measurements: [
					{
						trackId,
						elementId: element.id,
						name: element.name,
						measuredLufs: loudness.lufs,
					},
				],
				targetLufs,
			});
			if (warnings.length > 0 && changes.length === 0) {
				toast.info(warnings[0]);
				return;
			}

			editor.command.execute({
				command: new NormalizeLoudnessCommand({ changes }),
			});
			toast.success(
				describeChange({
					measuredLufs: loudness.lufs,
					volumeDb: changes[0].volumeDb,
					clamped: changes[0].clamped,
				}),
			);
		} catch (error) {
			toast.error("Could not measure this clip's loudness.");
			console.error(error);
		} finally {
			setBusy(false);
		}
	};

	const resetVolume = () => {
		try {
			editor.command.execute({
				command: new NormalizeLoudnessCommand({
					changes: [resetVolumeChange({ trackId, elementId: element.id })],
				}),
			});
			toast.success("Volume reset to 0 dB");
		} catch (error) {
			console.error(error);
			toast.error("Could not reset the volume.");
		}
	};

	const resetTrackVolume = () => {
		const ids = fadeTargetIds({
			elements:
				findTrackInSceneTracks({
					tracks: editor.scenes.getActiveScene().tracks,
					trackId,
				})?.elements ?? [],
		});
		if (ids.length === 0) {
			toast.info("No sound clips on this track.");
			return;
		}
		try {
			editor.command.execute({
				command: new NormalizeLoudnessCommand({
					changes: resetVolumeChanges({ trackId, elementIds: ids }),
				}),
			});
			toast.success(
				`Volume reset to 0 dB on ${ids.length} clip${ids.length === 1 ? "" : "s"}`,
			);
		} catch (error) {
			console.error(error);
			toast.error("Could not reset the volume.");
		}
	};

	return (
		<Section collapsible sectionKey={`${element.id}:loudness`}>
			<SectionHeader>
				<SectionTitle>Loudness</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<SectionFields>
					{measured !== null && playedPeak !== null && (
						<>
							<p className="text-muted-foreground text-xs">
								{formatLufs({ lufs: measured.lufs })}
							</p>
							{playedPeak > TRUE_PEAK_LIMIT_DB ? (
								<>
									<p className="text-destructive text-xs">
										Peak {playedPeak.toFixed(1)} dBTP. Above -1 dBTP can distort
										after upload.
									</p>
									<Button
										variant="secondary"
										size="sm"
										className="self-start"
										onClick={() => {
											const next = peakFixVolumeDb({
												sourcePeakDb: measured.truePeakDb,
												volumeDb,
											});
											if (next === null) return;
											editor.command.execute({
												command: new NormalizeLoudnessCommand({
													changes: [
														{
															trackId,
															elementId: element.id,
															volumeDb: next,
															clamped: next === PEAK_FIX_MIN_VOLUME_DB,
														},
													],
												}),
											});
											toast.success(
												`Volume set to ${next.toFixed(1)} dB. Peak is now -1.0 dBTP.`,
											);
										}}
									>
										Lower to -1 dBTP
									</Button>
								</>
							) : (
								<p className="text-muted-foreground text-xs">
									Peak {playedPeak.toFixed(1)} dBTP
								</p>
							)}
						</>
					)}
					<SectionField label="Target">
						<div className="flex flex-wrap gap-1">
							{LOUDNESS_TARGETS.map((option) => (
								<Button
									key={option.id}
									variant={target === option.id ? "secondary" : "ghost"}
									size="sm"
									onClick={() => setTarget(option.id)}
								>
									{option.label} {option.lufs}
								</Button>
							))}
						</div>
					</SectionField>
					<div className="flex items-center gap-2">
						<Button
							variant="secondary"
							size="sm"
							disabled={busy}
							onClick={() => void run()}
						>
							{busy ? "Measuring…" : "Match loudness"}
						</Button>
						<Button
							variant="ghost"
							size="sm"
							disabled={busy || volumeDb === UNITY_VOLUME_DB}
							onClick={resetVolume}
						>
							Reset volume
						</Button>
						<Button
							variant="ghost"
							size="sm"
							disabled={busy}
							onClick={resetTrackVolume}
						>
							Reset every clip on this track
						</Button>
					</div>
				</SectionFields>
			</SectionContent>
		</Section>
	);
}
