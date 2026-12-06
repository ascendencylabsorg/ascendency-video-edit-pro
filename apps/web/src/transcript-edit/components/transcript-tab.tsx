"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useEditor } from "@/editor/use-editor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
	Section,
	SectionContent,
	SectionFields,
	SectionHeader,
	SectionTitle,
} from "@/components/section";
import { cn } from "@/utils/ui";
import { downloadBlob } from "@/utils/browser";
import { decodeAudioToFloat32 } from "@/media/audio";
import { DEFAULT_TRANSCRIPTION_SAMPLE_RATE } from "@/transcription/audio";
import { transcriptionService } from "@/services/transcription/service";
import { RemoveSilencesCommand } from "@/commands/timeline/element/remove-silences";
import { hasMediaId } from "@/timeline/element-utils";
import { mediaTime } from "@/wasm";
import type { AudioElement, VideoElement } from "@/timeline";
import type { TranscriptionWord } from "@/transcription/types";
import { planTranscriptCut } from "../word-cuts";
import { findFillerIndices } from "../fillers";
import { findPhraseMatches, flattenMatches } from "../search";
import { transcriptStats, transcriptStatsLabel } from "../stats";
import { invertSelection, markedWordsText } from "../selection";
import { wordTimelineTicks } from "../seek";
import { transcriptCaptionCues } from "../captions";
import {
	transcriptFileName,
	transcriptSrtFileName,
	transcriptToCaptionLines,
	transcriptToText,
	transcriptVttFileName,
} from "../text-export";
import { writeSrt, writeVtt } from "@/subtitles/write";
import { insertCaptionChunksAsTextTrack } from "@/subtitles/insert";
import { toggleRange, toggleWord, wordsFromResult } from "../words";
import {
	buildShortCommand,
	findHighlights,
	wordsOutsideHighlight,
} from "@/shorts";
import type { Highlight } from "@/shorts";

interface CachedTranscript {
	words: TranscriptionWord[];
	deleted: Set<number>;
}

/** Survives tab switches: each clip keeps its transcript and selection. */
const transcriptCache = new Map<string, CachedTranscript>();

export function TranscriptTab({
	element,
	trackId,
}: {
	element: AudioElement | VideoElement;
	trackId: string;
}) {
	// The panel reuses the mounted tab across clip selections, so the keyed
	// body makes a newly selected clip start from its own cached transcript.
	return (
		<TranscriptTabBody key={element.id} element={element} trackId={trackId} />
	);
}

function TranscriptTabBody({
	element,
	trackId,
}: {
	element: AudioElement | VideoElement;
	trackId: string;
}) {
	const editor = useEditor();
	const cached = transcriptCache.get(element.id);
	const [words, setWords] = useState<TranscriptionWord[] | null>(
		cached?.words ?? null,
	);
	const [deleted, setDeleted] = useState<Set<number>>(
		new Set(cached?.deleted ?? []),
	);
	const [busy, setBusy] = useState(false);
	const [progressLabel, setProgressLabel] = useState("Preparing audio…");
	const [lastClicked, setLastClicked] = useState<number | null>(null);
	const [query, setQuery] = useState("");
	const [highlights, setHighlights] = useState<Highlight[] | null>(null);

	const matches = useMemo(
		() => findPhraseMatches({ words: words ?? [], query }),
		[words, query],
	);
	const matched = useMemo(
		() => new Set(flattenMatches({ matches })),
		[matches],
	);

	const remember = ({
		words: nextWords,
		deleted: nextDeleted,
	}: {
		words: TranscriptionWord[] | null;
		deleted: ReadonlySet<number>;
	}) => {
		if (!nextWords) {
			transcriptCache.delete(element.id);
			return;
		}
		transcriptCache.set(element.id, {
			words: nextWords,
			deleted: new Set(nextDeleted),
		});
	};

	const transcribe = async () => {
		const asset = hasMediaId(element)
			? editor.media
					.getAssets()
					.find((candidate) => candidate.id === element.mediaId)
			: undefined;
		if (!asset || !asset.file) {
			toast.error("The media for this clip is not available.");
			return;
		}

		setBusy(true);
		setProgressLabel("Preparing audio…");
		try {
			const { samples } = await decodeAudioToFloat32({
				audioBlob: asset.file,
				sampleRate: DEFAULT_TRANSCRIPTION_SAMPLE_RATE,
			});

			setProgressLabel("Transcribing…");
			const result = await transcriptionService.transcribe({
				audioData: samples,
			});
			const nextWords = wordsFromResult({ result });
			if (nextWords.length === 0) {
				toast.info("No speech found in this clip.");
				return;
			}

			setWords(nextWords);
			setDeleted(new Set());
			setLastClicked(null);
			setHighlights(null);
			remember({ words: nextWords, deleted: new Set() });
		} catch (error) {
			toast.error("Could not transcribe this clip.");
			console.error(error);
		} finally {
			setBusy(false);
		}
	};

	/** The clip is now split into pieces: each needs its own transcription. */
	const forgetWords = () => {
		remember({ words: null, deleted: new Set() });
		setWords(null);
		setDeleted(new Set());
		setLastClicked(null);
		setQuery("");
		setHighlights(null);
	};

	/** One command for the whole selection, so one undo puts the clip back. */
	const cutWords = ({ deleted: toCut }: { deleted: ReadonlySet<number> }) => {
		if (!words || toCut.size === 0) return;

		const plan = planTranscriptCut({
			words,
			deleted: toCut,
			element,
			fps: editor.project.getActive().settings.fps,
		});
		editor.command.execute({
			command: new RemoveSilencesCommand({
				trackId,
				elementId: element.id,
				keep: plan.keep,
				ripple: true,
			}),
		});
		toast.success(
			`Cut ${toCut.size} word${toCut.size === 1 ? "" : "s"} (${(plan.removedTicks / 120_000).toFixed(1)} s)`,
		);

		forgetWords();
	};

	const cut = () => cutWords({ deleted });

	const copyTranscript = async ({ withTimes }: { withTimes: boolean }) => {
		try {
			const text = transcriptToText({ words: words ?? [], deleted, withTimes });
			if (!text) {
				toast.info("Nothing to copy.");
				return;
			}
			await navigator.clipboard.writeText(text);
			toast.success("Transcript copied");
		} catch (error) {
			toast.error("Could not copy the transcript.");
			console.error(error);
		}
	};

	const downloadTranscript = () => {
		const text = transcriptToText({
			words: words ?? [],
			deleted,
			withTimes: true,
		});
		if (!text) {
			toast.info("Nothing to download.");
			return;
		}
		downloadBlob({
			blob: new Blob([text], { type: "text/plain;charset=utf-8" }),
			filename: transcriptFileName({ clipName: element.name }),
		});
		toast.success("Transcript downloaded");
	};

	const downloadSubtitles = () => {
		const lines = transcriptToCaptionLines({ words: words ?? [], deleted });
		if (lines.length === 0) {
			toast.info("Nothing to download.");
			return;
		}
		downloadBlob({
			blob: new Blob([writeSrt({ lines })], {
				type: "application/x-subrip;charset=utf-8",
			}),
			filename: transcriptSrtFileName({ clipName: element.name }),
		});
		toast.success("Subtitles downloaded");
	};

	const downloadSubtitlesVtt = () => {
		const lines = transcriptToCaptionLines({ words: words ?? [], deleted });
		if (lines.length === 0) {
			toast.info("Nothing to download.");
			return;
		}
		downloadBlob({
			blob: new Blob([writeVtt({ lines })], {
				type: "text/vtt;charset=utf-8",
			}),
			filename: transcriptVttFileName({ clipName: element.name }),
		});
		toast.success("Subtitles downloaded");
	};

	const addCaptions = () => {
		const captions = transcriptCaptionCues({
			words: words ?? [],
			deleted,
			element,
		});
		if (captions.length === 0) {
			toast.info("Nothing to add.");
			return;
		}
		try {
			insertCaptionChunksAsTextTrack({ editor, captions });
			toast.success(
				`Added ${captions.length} caption${captions.length === 1 ? "" : "s"}`,
			);
		} catch (error) {
			toast.error("Could not add the captions.");
			console.error(error);
		}
	};

	const selectWord = ({
		index,
		extend,
	}: {
		index: number;
		extend: boolean;
	}) => {
		const nextDeleted =
			extend && lastClicked !== null
				? toggleRange({ deleted, from: lastClicked, to: index })
				: toggleWord({ deleted, index });
		setDeleted(nextDeleted);
		setLastClicked(index);
		remember({ words, deleted: nextDeleted });
	};

	const jumpToWord = ({ index }: { index: number }) => {
		const word = words?.[index];
		if (!word) return;

		const ticks = wordTimelineTicks({ seconds: word.start, element });
		if (ticks === null) {
			toast.info("That word is outside the clip.");
			return;
		}
		editor.playback.seek({ time: mediaTime({ ticks }) });
	};

	const findHighlightSpans = () => {
		if (!words) return;

		const found = findHighlights({ words });
		setHighlights(found);
		if (found.length === 0) {
			toast.info("No part between 15 and 60 seconds found.");
		}
	};

	/** Marks every word outside the span, then cuts in one command. */
	const keepOnlyHighlight = ({ highlight }: { highlight: Highlight }) => {
		cutWords({
			deleted: wordsOutsideHighlight({
				highlight,
				wordCount: words?.length ?? 0,
			}),
		});
	};

	/** The same cut plus the 9:16 canvas, in one undo step. */
	const makeShort = ({ highlight }: { highlight: Highlight }) => {
		if (!words) return;

		const { canvasSize, fps } = editor.project.getActive().settings;
		editor.command.execute({
			command: buildShortCommand({
				highlight,
				words,
				clip: element,
				trackId,
				fps,
				canvas: canvasSize,
			}),
		});
		toast.success(
			`Short made: 9:16, ${Math.round(highlight.end - highlight.start)} s`,
		);

		forgetWords();
	};

	return (
		<>
			<Section collapsible sectionKey={`${element.id}:transcript`}>
				<SectionHeader>
					<SectionTitle>Transcript</SectionTitle>
				</SectionHeader>
				<SectionContent>
					<SectionFields>
						{words === null ? (
							<>
								<p className="text-muted-foreground text-xs">
									Transcribe this clip, then click any word to cut it out.
								</p>
								<div className="flex items-center gap-2">
									<Button
										variant="secondary"
										size="sm"
										disabled={busy}
										onClick={transcribe}
									>
										{busy ? progressLabel : "Transcribe"}
									</Button>
								</div>
							</>
						) : (
							<>
								<Input
									placeholder="Find words…"
									value={query}
									onChange={(event) => setQuery(event.target.value)}
									className="h-8 text-xs"
								/>
								{query.trim() !== "" && (
									<p className="text-muted-foreground text-xs">
										{matches.length} match{matches.length === 1 ? "" : "es"}
									</p>
								)}
								<p className="text-muted-foreground text-xs">
									{transcriptStatsLabel({
										stats: transcriptStats({ words, deleted }),
									})}
								</p>
								<div className="flex flex-wrap gap-x-1 gap-y-1.5 text-sm leading-6">
									{words.map((word, index) => (
										<button
											key={index}
											type="button"
											className={cn(
												"rounded px-0.5",
												deleted.has(index)
													? "text-muted-foreground line-through bg-destructive/15"
													: "hover:bg-accent",
												matched.has(index) &&
													!deleted.has(index) &&
													"bg-primary/20",
											)}
											onClick={(event) =>
												selectWord({
													index,
													extend: event.shiftKey && lastClicked !== null,
												})
											}
											onDoubleClick={() => jumpToWord({ index })}
										>
											{word.text.trim()}
										</button>
									))}
								</div>
								<div className="flex items-center gap-2">
									<Button
										variant="ghost"
										size="sm"
										disabled={busy || matches.length === 0}
										onClick={() => {
											const next = new Set([
												...deleted,
												...flattenMatches({ matches }),
											]);
											setDeleted(next);
											remember({ words, deleted: next });
											toast.success(
												`Selected ${matched.size} word${matched.size === 1 ? "" : "s"}`,
											);
										}}
									>
										Select matches
									</Button>
									<Button
										variant="ghost"
										size="sm"
										disabled={busy}
										onClick={() => {
											const found = findFillerIndices({ words });
											if (found.length === 0) {
												toast.info("No filler words found.");
												return;
											}
											const next = new Set([...deleted, ...found]);
											setDeleted(next);
											remember({ words, deleted: next });
											toast.success(
												`Selected ${found.length} filler word${found.length === 1 ? "" : "s"}`,
											);
										}}
									>
										Select filler words
									</Button>
									<Button
										variant="ghost"
										size="sm"
										disabled={busy || !words || words.length === 0}
										onClick={() => {
											const next = invertSelection({
												count: words.length,
												deleted,
											});
											setDeleted(next);
											remember({ words, deleted: next });
											toast.success(
												`${next.size} word${next.size === 1 ? "" : "s"} marked`,
											);
										}}
									>
										Invert selection
									</Button>
									<Button
										variant="secondary"
										size="sm"
										disabled={busy || deleted.size === 0}
										onClick={cut}
									>
										{deleted.size === 0
											? "Cut selected words"
											: `Cut ${deleted.size} word${deleted.size === 1 ? "" : "s"}`}
									</Button>
									<Button
										variant="ghost"
										size="sm"
										disabled={deleted.size === 0}
										onClick={() => {
											const nextDeleted = new Set<number>();
											setDeleted(nextDeleted);
											setLastClicked(null);
											setQuery("");
											remember({ words, deleted: nextDeleted });
										}}
									>
										Clear
									</Button>
									<Button
										variant="ghost"
										size="sm"
										disabled={deleted.size === 0}
										onClick={async () => {
											try {
												await navigator.clipboard.writeText(
													markedWordsText({ words: words ?? [], deleted }),
												);
												toast.success(
													`Copied ${deleted.size} word${deleted.size === 1 ? "" : "s"}`,
												);
											} catch {
												toast.error("Could not copy the words.");
											}
										}}
									>
										Copy marked words
									</Button>
								</div>
								<p className="text-muted-foreground text-xs">
									Shift-click to select a run of words. Double-click a word to
									jump to it.
								</p>
								<div className="flex items-center gap-2">
									<Button
										variant="ghost"
										size="sm"
										disabled={busy}
										onClick={() => copyTranscript({ withTimes: false })}
									>
										Copy text
									</Button>
									<Button
										variant="ghost"
										size="sm"
										disabled={busy}
										onClick={() => copyTranscript({ withTimes: true })}
									>
										Copy with times
									</Button>
									<Button
										variant="ghost"
										size="sm"
										disabled={busy}
										onClick={downloadTranscript}
									>
										Download .txt
									</Button>
									<Button
										variant="ghost"
										size="sm"
										disabled={busy}
										onClick={downloadSubtitles}
									>
										Download .srt
									</Button>
									<Button
										variant="ghost"
										size="sm"
										disabled={busy}
										onClick={downloadSubtitlesVtt}
									>
										Download .vtt
									</Button>
									<Button
										variant="ghost"
										size="sm"
										disabled={busy}
										onClick={addCaptions}
									>
										Add as captions
									</Button>
								</div>
							</>
						)}
					</SectionFields>
				</SectionContent>
			</Section>
			{words !== null && (
				<Section collapsible sectionKey={`${element.id}:highlights`}>
					<SectionHeader>
						<SectionTitle>Highlights</SectionTitle>
					</SectionHeader>
					<SectionContent>
						<SectionFields>
							<div className="flex items-center gap-2">
								<Button
									variant="secondary"
									size="sm"
									disabled={busy}
									onClick={findHighlightSpans}
								>
									Find highlights
								</Button>
							</div>
							{highlights !== null && highlights.length > 0 && (
								<div className="flex flex-col gap-1.5">
									{highlights.map((highlight) => (
										<div
											key={highlight.firstWordIndex}
											className="flex items-center gap-2"
										>
											<p className="text-muted-foreground min-w-0 flex-1 truncate text-xs">
												{clockText({ seconds: highlight.start })} -{" "}
												{clockText({ seconds: highlight.end })} ·{" "}
												{highlight.text}
											</p>
											<Button
												variant="ghost"
												size="sm"
												disabled={busy}
												onClick={() =>
													jumpToWord({ index: highlight.firstWordIndex })
												}
											>
												Jump
											</Button>
											<Button
												variant="ghost"
												size="sm"
												disabled={busy}
												onClick={() => keepOnlyHighlight({ highlight })}
											>
												Keep only this
											</Button>
											<Button
												variant="ghost"
												size="sm"
												disabled={busy}
												onClick={() => makeShort({ highlight })}
											>
												Make a short
											</Button>
										</div>
									))}
								</div>
							)}
							{highlights !== null && highlights.length > 0 && (
								<p className="text-muted-foreground text-xs">
									Tip: use History, Save a copy of this version, first, to keep
									the long video.
								</p>
							)}
						</SectionFields>
					</SectionContent>
				</Section>
			)}
		</>
	);
}

/** "0:42" for a source second — the shape the highlight rows read in. */
function clockText({ seconds }: { seconds: number }): string {
	const total = Math.max(0, Math.round(seconds));
	const minutes = Math.floor(total / 60);
	const remainder = total % 60;
	return `${minutes}:${String(remainder).padStart(2, "0")}`;
}
