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
	trackLoudnessMeasurements,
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

	// The measurement of one clip's source media, cached; null when the media is gone.
	const loudnessOf = async ({
		target: clip,
	}: {
		target: AudioElement | VideoElement;
	}): Promise<MeasuredLoudness | null> => {
		const cached = measuredLoudnessCache.get(clip.id);
		if (cached !== undefined) return cached;

		const asset = hasMediaId(clip)
			? editor.media
					.getAssets()
					.find((candidate) => candidate.id === clip.mediaId)
			: undefined;
		if (!asset || !asset.file) return null;

		const loudness = await measureLoudness({ file: asset.file });
		measuredLoudnessCache.set(clip.id, loudness);
		return loudness;
	};

	const run = async () => {
		setBusy(true);
		try {
			const loudness = await loudnessOf({ target: element });
			if (loudness === null) {
				toast.error("The media for this clip is not available.");
				return;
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

	const matchTrack = async () => {
		setBusy(true);
		try {
			const track = findTrackInSceneTracks({
				tracks: editor.scenes.getActiveScene().tracks,
				trackId,
			});
			const ids = fadeTargetIds({ elements: track?.elements ?? [] });
			if (ids.length === 0) {
				toast.info("No sound clips on this track.");
				return;
			}

			let skipped = 0;
			const clips: { elementId: string; name: string; lufs: number }[] = [];
			// Sequential on purpose: one decode at a time keeps memory flat.
			for (const id of ids) {
				const clip = track?.elements.find((candidate) => candidate.id === id);
				if (!clip) continue;
				if (clip.type !== "audio" && clip.type !== "video") continue;

				const loudness = await loudnessOf({ target: clip });
				if (loudness === null) {
					skipped += 1;
					continue;
				}
				clips.push({
					elementId: clip.id,
					name: clip.name,
					lufs: loudness.lufs,
				});
			}

			if (clips.length === 0) {
				toast.error("The media for these clips is not available.");
				return;
			}

			const targetLufs =
				LOUDNESS_TARGETS.find((option) => option.id === target)?.lufs ??
				LOUDNESS_TARGETS[0].lufs;
			const { changes, warnings } = planLoudnessNormalization({
				measurements: trackLoudnessMeasurements({ trackId, clips }),
				targetLufs,
			});
			if (changes.length === 0) {
				toast.info(warnings[0] ?? "Nothing to change.");
				return;
			}

			editor.command.execute({
				command: new NormalizeLoudnessCommand({ changes }),
			});
			toast.success(
				`Matched ${changes.length} clip${changes.length === 1 ? "" : "s"} to ${targetLufs} LUFS` +
					(skipped > 0 ? `, ${skipped} skipped` : ""),
			);
		} catch (error) {
			console.error(error);
			toast.error("Could not match the loudness.");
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
						<Button
							variant="ghost"
							size="sm"
							disabled={busy}
							onClick={() => void matchTrack()}
						>
							{busy ? "Measuring…" : "Match every clip on this track"}
						</Button>
					</div>
				</SectionFields>
			</SectionContent>
		</Section>
	);
}
