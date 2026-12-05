"use client";

import { useRef, useState, type ChangeEvent } from "react";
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
import { planPacing, shotLengths, summary } from "@/pacing/plan";
import { buildPacingCommand } from "@/pacing/apply";
import { SplitAtCutsCommand } from "@/commands/timeline/element/split-at-cuts";
import { AddBeatBookmarksCommand } from "@/commands/scene/add-beat-bookmarks";
import { ClearBookmarksCommand } from "@/commands/scene/clear-bookmarks";
import {
	bookmarkJumpTarget,
	CLIP_BOOKMARK_COLOR,
	CLIP_BOOKMARK_NOTE,
	SHOT_BOOKMARK_COLOR,
	SHOT_BOOKMARK_NOTE,
	TRANSITION_BOOKMARK_COLOR,
	TRANSITION_BOOKMARK_NOTE,
	bookmarkSourceSeconds,
	clipStartTicks,
	INTERVAL_BOOKMARK_NOTE,
	intervalBookmarkTicks,
	shotTimesOnTimeline,
	transitionCutTicks,
} from "@/timeline/bookmarks";
import { clipJumpTarget } from "@/timeline/bookmarks/clip-bookmarks";
import { transitionJumpTarget } from "@/timeline/bookmarks/transition-bookmarks";
import {
	shotListText,
	shotListFileName,
	shotRows,
	type ShotRow,
} from "@/media-index/shot-list";
import { downloadBuffer } from "@/export";
import { safeFileBase } from "@/interchange/timeline-file";
import { hasMediaId } from "@/timeline/element-utils";
import { planCloseGaps, planCloseGapsAllTracks } from "@/timeline/close-gaps";
import { findTrackInSceneTracks } from "@/timeline/track-element-update";
import { mediaTime, mediaTimeToSeconds } from "@/wasm";
import type { VideoElement } from "@/timeline";
import type { PacingClip } from "@/pacing/plan";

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
	const [shots, setShots] = useState<ShotRow[]>([]);
	const fileInputRef = useRef<HTMLInputElement>(null);
	const [referenceBusy, setReferenceBusy] = useState(false);
	const [referenceProgress, setReferenceProgress] = useState(0);
	/** Shot lengths of the reference video, or null until one is analysed. */
	const [referenceShots, setReferenceShots] = useState<number[] | null>(null);

	/** The video clips this track holds, in timeline order, for the pacing plan. */
	const trackVideoClips = (): PacingClip[] => {
		const track = findTrackInSceneTracks({
			tracks: editor.scenes.getActiveScene().tracks,
			trackId,
		});
		return (track?.elements ?? [])
			.filter((clip) => clip.type === "video")
			.map((clip) => ({
				id: clip.id,
				duration: mediaTimeToSeconds({ time: clip.duration }),
			}));
	};

	/**
	 * The chosen reference video's shot lengths, found with the same detector
	 * "Detect scenes" runs. Only the cut times are kept: the file stays out of
	 * the media library.
	 */
	const analyseReference = async ({
		event,
	}: {
		event: ChangeEvent<HTMLInputElement>;
	}) => {
		const file = event.target.files?.[0];
		if (event.target) {
			event.target.value = "";
		}
		if (!file) {
			return;
		}

		setReferenceBusy(true);
		setReferenceProgress(0);
		setReferenceShots(null);
		try {
			const { video, dispose } = await loadVideoElement({ file });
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
					onProgress: setReferenceProgress,
				});
				setReferenceShots(
					shotLengths({
						cuts: cuts.map((cut) => cut.time),
						duration: video.duration,
					}),
				);
			} finally {
				// Drops the video element and revokes the object URL it was read from.
				dispose();
			}
		} catch (error) {
			toast.error("Could not analyse this video.");
			console.error(error);
		} finally {
			setReferenceBusy(false);
		}
	};

	const recutToPacing = () => {
		if (!referenceShots) {
			return;
		}
		try {
			const plan = planPacing({
				shots: referenceShots,
				clips: trackVideoClips(),
			});
			const command = buildPacingCommand({ editor, trackId, plan });
			editor.command.execute({ command });
			toast.success(`Recut to ${plan.length} shots`);
		} catch (error) {
			toast.error("Could not recut the clips.");
			console.error(error);
		}
	};

	const referenceSummary = referenceShots
		? summary({ shots: referenceShots })
		: null;
	const canRecut =
		!referenceBusy && referenceShots !== null && trackVideoClips().length > 0;

	/** Source seconds where the shot changes, or null once an error was shown. */
	const findCuts = async (): Promise<number[] | null> => {
		try {
			const asset = hasMediaId(element)
				? editor.media
						.getAssets()
						.find((candidate) => candidate.id === element.mediaId)
				: undefined;
			if (!asset || !asset.file) {
				toast.error("The media for this clip is not available.");
				return null;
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
				return cuts.map((cut) => cut.time);
			} finally {
				dispose();
			}
		} catch (error) {
			toast.error("Could not analyse this video.");
			console.error(error);
			return null;
		}
	};

	const run = async () => {
		setBusy(true);
		setProgress(0);
		try {
			const cuts = await findCuts();
			if (!cuts) return;
			if (cuts.length === 0) {
				toast.info("No shot changes found.");
				return;
			}

			const cutTicks = shotTimesOnTimeline({
				cutSeconds: cuts,
				element,
				fps: editor.project.getActive().settings.fps,
			});
			setShots(
				shotRows({
					cutTicks,
					clipStart: element.startTime,
					clipEnd: element.startTime + element.duration,
				}),
			);

			const command = new SplitAtCutsCommand({
				trackId,
				elementId: element.id,
				cutSeconds: cuts,
				fps: editor.project.getActive().settings.fps,
			});
			editor.command.execute({ command });
			toast.success(`Split into ${command.getPieceIds().length} shots`);
		} finally {
			setBusy(false);
		}
	};

	const mark = async () => {
		setBusy(true);
		setProgress(0);
		try {
			const cuts = await findCuts();
			if (!cuts) return;
			if (cuts.length === 0) {
				toast.info("No shot changes found.");
				return;
			}

			const times = shotTimesOnTimeline({
				cutSeconds: cuts,
				element,
				fps: editor.project.getActive().settings.fps,
			});
			setShots(
				shotRows({
					cutTicks: times,
					clipStart: element.startTime,
					clipEnd: element.startTime + element.duration,
				}),
			);
			editor.command.execute({
				command: new AddBeatBookmarksCommand({
					times,
					note: SHOT_BOOKMARK_NOTE,
					color: SHOT_BOOKMARK_COLOR,
				}),
			});
			toast.success(
				`Marked ${times.length} shot change${times.length === 1 ? "" : "s"}`,
			);
		} finally {
			setBusy(false);
		}
	};

	const splitAtBookmarks = () => {
		try {
			const seconds = bookmarkSourceSeconds({
				bookmarkTicks: editor.scenes
					.getActiveScene()
					.bookmarks.map((bookmark) => bookmark.time),
				element,
			});
			if (seconds.length === 0) {
				toast.info("No bookmarks inside this clip.");
				return;
			}

			const command = new SplitAtCutsCommand({
				trackId,
				elementId: element.id,
				cutSeconds: seconds,
				fps: editor.project.getActive().settings.fps,
			});
			editor.command.execute({ command });
			toast.success(`Split into ${command.getPieceIds().length} pieces`);
		} catch (error) {
			toast.error("Could not split this clip.");
			console.error(error);
		}
	};

	const closeGaps = () => {
		try {
			const main = editor.scenes.getActiveScene().tracks.main;
			const moves = planCloseGaps({
				trackId: main.id,
				elements: main.elements,
			});
			if (moves.length === 0) {
				toast.info("No gaps on the main track.");
				return;
			}
			editor.timeline.moveElements({ moves });
			toast.success(
				`Closed gaps: moved ${moves.length} clip${moves.length === 1 ? "" : "s"}`,
			);
		} catch (error) {
			toast.error("Could not close the gaps.");
			console.error(error);
		}
	};

	const closeGapsOnEveryTrack = () => {
		try {
			const moves = planCloseGapsAllTracks({
				tracks: editor.scenes.getActiveScene().tracks,
			});
			if (moves.length === 0) {
				toast.info("No gaps on any track.");
				return;
			}
			editor.timeline.moveElements({ moves });
			toast.success(
				`Closed gaps: moved ${moves.length} clip${moves.length === 1 ? "" : "s"}`,
			);
		} catch (error) {
			toast.error("Could not close the gaps.");
			console.error(error);
		}
	};

	const bookmarkEveryClip = () => {
		try {
			const times = clipStartTicks({
				elements: editor.scenes.getActiveScene().tracks.main.elements,
			});
			if (times.length === 0) {
				toast.info("No clips on the main track.");
				return;
			}
			editor.command.execute({
				command: new AddBeatBookmarksCommand({
					times,
					note: CLIP_BOOKMARK_NOTE,
					color: CLIP_BOOKMARK_COLOR,
				}),
			});
			toast.success(
				`Bookmarked ${times.length} clip${times.length === 1 ? "" : "s"}`,
			);
		} catch (error) {
			toast.error("Could not bookmark the clips.");
			console.error(error);
		}
	};

	const bookmarkEveryTransition = () => {
		try {
			const times = transitionCutTicks({
				elements: editor.scenes.getActiveScene().tracks.main.elements,
			});
			if (times.length === 0) {
				toast.info("No transitions on the main track.");
				return;
			}
			editor.command.execute({
				command: new AddBeatBookmarksCommand({
					times,
					note: TRANSITION_BOOKMARK_NOTE,
					color: TRANSITION_BOOKMARK_COLOR,
				}),
			});
			toast.success(
				`Bookmarked ${times.length} transition${times.length === 1 ? "" : "s"}`,
			);
		} catch (error) {
			toast.error("Could not bookmark the transitions.");
			console.error(error);
		}
	};

	const bookmarkEveryInterval = () => {
		try {
			const times = intervalBookmarkTicks({
				totalTicks: editor.timeline.getTotalDuration(),
			});
			if (times.length === 0) {
				toast.info("Add a clip first.");
				return;
			}
			editor.command.execute({
				command: new AddBeatBookmarksCommand({
					times,
					note: INTERVAL_BOOKMARK_NOTE,
					color: CLIP_BOOKMARK_COLOR,
				}),
			});
			toast.success(
				`Added ${times.length} bookmark${times.length === 1 ? "" : "s"}`,
			);
		} catch (error) {
			toast.error("Could not add the bookmarks.");
			console.error(error);
		}
	};

	const clearBookmarks = () => {
		const command = new ClearBookmarksCommand();
		editor.command.execute({ command });
		const n = command.getRemovedCount();
		if (n === 0) {
			toast.info("No bookmarks to clear.");
			return;
		}
		toast.success(`Cleared ${n} bookmark${n === 1 ? "" : "s"}`);
	};

	const clearIntervalBookmarks = () => {
		const command = new ClearBookmarksCommand({ note: INTERVAL_BOOKMARK_NOTE });
		editor.command.execute({ command });
		const n = command.getRemovedCount();
		if (n === 0) {
			toast.info("No 10 s bookmarks to clear.");
			return;
		}
		toast.success(`Cleared ${n} bookmark${n === 1 ? "" : "s"}`);
	};

	const clearClipBookmarks = () => {
		const command = new ClearBookmarksCommand({ note: CLIP_BOOKMARK_NOTE });
		editor.command.execute({ command });
		const n = command.getRemovedCount();
		if (n === 0) {
			toast.info("No clip bookmarks to clear.");
			return;
		}
		toast.success(`Cleared ${n} bookmark${n === 1 ? "" : "s"}`);
	};

	const clearTransitionBookmarks = () => {
		const command = new ClearBookmarksCommand({
			note: TRANSITION_BOOKMARK_NOTE,
		});
		editor.command.execute({ command });
		const n = command.getRemovedCount();
		if (n === 0) {
			toast.info("No transition bookmarks to clear.");
			return;
		}
		toast.success(`Cleared ${n} bookmark${n === 1 ? "" : "s"}`);
	};

	const jumpToBookmark = ({
		direction,
	}: {
		direction: "previous" | "next";
	}) => {
		const times = editor.scenes
			.getActiveScene()
			.bookmarks.map((bookmark) => bookmark.time);
		const target = bookmarkJumpTarget({
			times,
			currentTicks: editor.playback.getCurrentTime(),
			direction,
		});
		if (target === null) {
			toast.info(
				direction === "next"
					? "No bookmark after the playhead."
					: "No bookmark before the playhead.",
			);
			return;
		}
		editor.playback.seek({ time: mediaTime({ ticks: target }) });
	};

	const jumpToClip = ({ direction }: { direction: "previous" | "next" }) => {
		const target = clipJumpTarget({
			elements: editor.scenes.getActiveScene().tracks.main.elements,
			currentTicks: editor.playback.getCurrentTime(),
			direction,
		});
		if (target === null) {
			toast.info(
				direction === "next"
					? "No clip after the playhead."
					: "No clip before the playhead.",
			);
			return;
		}
		editor.playback.seek({ time: mediaTime({ ticks: target }) });
	};

	const jumpToTransition = ({
		direction,
	}: {
		direction: "previous" | "next";
	}) => {
		const target = transitionJumpTarget({
			elements: editor.scenes.getActiveScene().tracks.main.elements,
			currentTicks: editor.playback.getCurrentTime(),
			direction,
		});
		if (target === null) {
			toast.info(
				direction === "next"
					? "No transition after the playhead."
					: "No transition before the playhead.",
			);
			return;
		}
		editor.playback.seek({ time: mediaTime({ ticks: target }) });
	};

	return (
		<>
			<Section collapsible sectionKey={`${element.id}:scene-cuts`}>
				<SectionHeader>
					<SectionTitle>Shot changes</SectionTitle>
				</SectionHeader>
				<SectionContent>
					<SectionFields>
						<p className="text-muted-foreground text-xs">
							Finds where the shot changes, then cuts the clip there or marks
							each change with a bookmark.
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
							<Button
								variant="ghost"
								size="sm"
								disabled={busy}
								onClick={() => void mark()}
							>
								Mark shot changes
							</Button>
						</div>
						<div className="flex items-center gap-2">
							<Button
								variant="ghost"
								size="sm"
								disabled={busy}
								onClick={splitAtBookmarks}
							>
								Split at bookmarks
							</Button>
							<Button
								variant="ghost"
								size="sm"
								disabled={busy}
								onClick={closeGaps}
							>
								Close gaps
							</Button>
							<Button
								variant="ghost"
								size="sm"
								disabled={busy}
								onClick={closeGapsOnEveryTrack}
							>
								Close gaps on every track
							</Button>
							<Button
								variant="ghost"
								size="sm"
								disabled={busy}
								onClick={bookmarkEveryClip}
							>
								Bookmark every clip
							</Button>
							<Button
								variant="ghost"
								size="sm"
								disabled={busy}
								onClick={bookmarkEveryInterval}
							>
								Bookmark every 10 s
							</Button>
							<Button
								variant="ghost"
								size="sm"
								disabled={busy}
								onClick={bookmarkEveryTransition}
							>
								Bookmark every transition
							</Button>
							<Button
								variant="ghost"
								size="sm"
								disabled={busy}
								onClick={clearBookmarks}
							>
								Clear bookmarks
							</Button>
							<Button
								variant="ghost"
								size="sm"
								disabled={busy}
								onClick={clearIntervalBookmarks}
							>
								Clear 10 s bookmarks
							</Button>
							<Button
								variant="ghost"
								size="sm"
								disabled={busy}
								onClick={clearClipBookmarks}
							>
								Clear clip bookmarks
							</Button>
							<Button
								variant="ghost"
								size="sm"
								disabled={busy}
								onClick={clearTransitionBookmarks}
							>
								Clear transition bookmarks
							</Button>
							<Button
								variant="ghost"
								size="sm"
								disabled={busy}
								onClick={() => jumpToBookmark({ direction: "previous" })}
							>
								Previous bookmark
							</Button>
							<Button
								variant="ghost"
								size="sm"
								disabled={busy}
								onClick={() => jumpToBookmark({ direction: "next" })}
							>
								Next bookmark
							</Button>
							<Button
								variant="ghost"
								size="sm"
								disabled={busy}
								onClick={() => jumpToClip({ direction: "previous" })}
							>
								Previous clip
							</Button>
							<Button
								variant="ghost"
								size="sm"
								disabled={busy}
								onClick={() => jumpToClip({ direction: "next" })}
							>
								Next clip
							</Button>
							<Button
								variant="ghost"
								size="sm"
								disabled={busy}
								onClick={() => jumpToTransition({ direction: "previous" })}
							>
								Previous transition
							</Button>
							<Button
								variant="ghost"
								size="sm"
								disabled={busy}
								onClick={() => jumpToTransition({ direction: "next" })}
							>
								Next transition
							</Button>
						</div>
						{shots.length > 0 && (
							<>
								<div className="flex flex-col gap-1">
									{shots.map((row) => (
										<Button
											key={row.index}
											variant="ghost"
											size="sm"
											className="h-7 justify-start text-xs"
											onClick={() =>
												editor.playback.seek({
													time: mediaTime({ ticks: row.start }),
												})
											}
										>
											{row.label}
										</Button>
									))}
								</div>
								<div className="flex gap-1">
									<Button
										variant="ghost"
										size="sm"
										className="h-7 justify-start text-xs"
										onClick={async () => {
											try {
												await navigator.clipboard.writeText(
													shotListText({ rows: shots }),
												);
												toast.success(`Copied ${shots.length} shots`);
											} catch {
												toast.error("Could not copy the shot list.");
											}
										}}
									>
										Copy shot list
									</Button>
									<Button
										variant="ghost"
										size="sm"
										className="h-7 justify-start text-xs"
										onClick={() => {
											try {
												downloadBuffer({
													buffer: new TextEncoder().encode(
														shotListText({ rows: shots }) + "\n",
													).buffer as ArrayBuffer,
													filename: shotListFileName({
														base: safeFileBase(
															editor.project.getActive().metadata.name,
														),
													}),
													mimeType: "text/plain",
												});
												toast.success(`Saved ${shots.length} shots`);
											} catch {
												toast.error("Could not save the shot list.");
											}
										}}
									>
										Download shot list
									</Button>
								</div>
							</>
						)}
					</SectionFields>
				</SectionContent>
			</Section>
			<Section collapsible sectionKey={`${element.id}:match-pacing`}>
				<SectionHeader>
					<SectionTitle>Match pacing</SectionTitle>
				</SectionHeader>
				<SectionContent>
					<SectionFields>
						<p className="text-muted-foreground text-xs">
							Cuts this track to the pacing of a reference video. Only its shot
							changes are used; its picture and sound stay out of the project.
						</p>
						<div className="flex items-center gap-2">
							<Button
								variant="secondary"
								size="sm"
								disabled={referenceBusy}
								onClick={() => fileInputRef.current?.click()}
							>
								{referenceBusy
									? `Looking… ${Math.round(referenceProgress * 100)}%`
									: "Choose a reference video"}
							</Button>
							<input
								ref={fileInputRef}
								type="file"
								accept="video/*"
								className="hidden"
								onChange={(event) => void analyseReference({ event })}
							/>
						</div>
						{referenceSummary && (
							<p className="text-muted-foreground text-xs">
								{referenceSummary.count} shots, average{" "}
								{referenceSummary.average} s
							</p>
						)}
						<Button
							variant="ghost"
							size="sm"
							disabled={!canRecut}
							onClick={recutToPacing}
						>
							Recut my clips to this pacing
						</Button>
					</SectionFields>
				</SectionContent>
			</Section>
		</>
	);
}
