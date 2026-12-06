"use client";

import { useEffect, useRef, useState } from "react";
import { TransitionTopIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Progress } from "@/components/ui/progress";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/utils/ui";
import {
	getExportMimeType,
	getExportFileExtension,
	downloadBuffer,
	captureCoverFromCanvas,
	clampExportRange,
	coverFileName,
	coverSize,
	gifPlan,
	isCoverImageType,
	buildProjectPack,
	renderGif,
	selectionExportRange,
	splitViewFileName,
	type CoverSource,
	type ExportRange,
} from "@/export";
import { Check, Copy, Download, RotateCcw } from "lucide-react";
import {
	EXPORT_FORMAT_VALUES,
	EXPORT_FRAME_RATE_LABELS,
	EXPORT_FRAME_RATE_VALUES,
	EXPORT_QUALITY_VALUES,
	EXPORT_RESOLUTION_LABELS,
	EXPORT_RESOLUTION_VALUES,
	exportFrameRateFor,
	isExportFrameRateChoice,
	isExportResolution,
	type ExportFormat,
	type ExportFrameRateChoice,
	type ExportQuality,
	type ExportResolution,
} from "@/export";
import {
	Section,
	SectionContent,
	SectionField,
	SectionHeader,
	SectionTitle,
} from "@/components/section";
import { useEditor } from "@/editor/use-editor";
import { CanvasRenderer } from "@/services/renderer/canvas-renderer";
import { TICKS_PER_SECOND, mediaTime, mediaTimeToSeconds } from "@/wasm";
import { DEFAULT_EXPORT_OPTIONS } from "@/export/defaults";
import { exportFileBase } from "@/export/file-name";
import { grabVideoFrame } from "@/media/freeze-frame-grab";
import { getElementsAtTime, hasMediaId } from "@/timeline";
import { FREEZE_REFUSALS, planFreezeFrame } from "@/timeline/freeze-frame";
import { toast } from "sonner";
import {
	buildTimelineFile,
	safeFileBase,
	TIMELINE_FILE_LABELS,
	type TimelineFileKind,
} from "@/interchange/timeline-file";
import {
	captionLinesFromTracks,
	captionsTextFileName,
	writePlainText,
	writeSrt,
	writeVtt,
} from "@/subtitles/write";
import { chaptersFromBookmarks } from "@/timeline/bookmarks";
import {
	bookmarksCsv,
	bookmarksCsvFileName,
	parseBookmarksCsv,
} from "@/timeline/bookmarks/csv";
import { chaptersFileName } from "@/timeline/bookmarks/chapters";
import { reviewPageHtml } from "@/review/page";
import { presentationPageHtml } from "@/review/presentation";
import { ImportBookmarksCommand } from "@/commands/scene";

function isExportFormat(value: string): value is ExportFormat {
	return EXPORT_FORMAT_VALUES.some((formatValue) => formatValue === value);
}

function isExportQuality(value: string): value is ExportQuality {
	return EXPORT_QUALITY_VALUES.some((qualityValue) => qualityValue === value);
}

export function ExportButton() {
	const [isExportPopoverOpen, setIsExportPopoverOpen] = useState(false);
	const editor = useEditor();
	const activeProject = useEditor((e) => e.project.getActiveOrNull());
	const hasProject = !!activeProject;

	const handlePopoverOpenChange = ({ open }: { open: boolean }) => {
		if (!open) {
			editor.project.cancelExport();
			editor.project.clearExportState();
		}
		setIsExportPopoverOpen(open);
	};

	return (
		<Popover
			open={isExportPopoverOpen}
			onOpenChange={(open) => handlePopoverOpenChange({ open })}
		>
			<PopoverTrigger asChild>
				<button
					type="button"
					className={cn(
						"bg-primary text-primary-foreground focus-visible:ring-ring focus-visible:ring-offset-background flex h-9 items-center gap-2 rounded-md px-4 text-sm font-medium transition-colors duration-150 hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none",
						hasProject ? "cursor-pointer" : "cursor-not-allowed opacity-50",
					)}
					onClick={hasProject ? () => setIsExportPopoverOpen(true) : undefined}
					disabled={!hasProject}
					onKeyDown={(event) => {
						if (hasProject && (event.key === "Enter" || event.key === " ")) {
							event.preventDefault();
							setIsExportPopoverOpen(true);
						}
					}}
				>
					<HugeiconsIcon icon={TransitionTopIcon} className="size-4" />
					<span>Export</span>
				</button>
			</PopoverTrigger>
			{hasProject && <ExportPopover onOpenChange={setIsExportPopoverOpen} />}
		</Popover>
	);
}

function ExportPopover({
	onOpenChange,
}: {
	onOpenChange: (open: boolean) => void;
}) {
	const editor = useEditor();
	const activeProject = useEditor((e) => e.project.getActive());
	const exportState = useEditor((e) => e.project.getExportState());
	const { isExporting, progress, result: exportResult } = exportState;
	const [fileName, setFileName] = useState<string>(
		activeProject?.metadata.name ?? "",
	);
	const [format, setFormat] = useState<ExportFormat>(
		DEFAULT_EXPORT_OPTIONS.format,
	);
	const [quality, setQuality] = useState<ExportQuality>(
		DEFAULT_EXPORT_OPTIONS.quality,
	);
	const [resolution, setResolution] = useState<ExportResolution>(
		DEFAULT_EXPORT_OPTIONS.resolution,
	);
	const [frameRateChoice, setFrameRateChoice] =
		useState<ExportFrameRateChoice>("project");
	const [shouldIncludeAudio, setShouldIncludeAudio] = useState<boolean>(
		DEFAULT_EXPORT_OPTIONS.includeAudio ?? true,
	);
	const [shouldReduceHiss, setShouldReduceHiss] = useState<boolean>(
		DEFAULT_EXPORT_OPTIONS.reduceHiss ?? false,
	);
	const [shouldEvenOutVolume, setShouldEvenOutVolume] = useState<boolean>(
		DEFAULT_EXPORT_OPTIONS.evenOutVolume ?? false,
	);
	const [shouldSplitView, setShouldSplitView] = useState<boolean>(false);
	const [coverSource, setCoverSource] = useState<CoverSource>("none");
	const [rangeChoice, setRangeChoice] = useState<"whole" | "selected">("whole");
	const selectedElements = useEditor((e) => e.selection.getSelectedElements());
	const hasSelection = selectedElements.length > 0;
	const [coverImage, setCoverImage] = useState<{
		blob: Blob;
		extension: "jpg" | "png";
		name: string;
	} | null>(null);
	const coverInputRef = useRef<HTMLInputElement>(null);
	const commentsInputRef = useRef<HTMLInputElement>(null);
	const [isMakingGif, setIsMakingGif] = useState(false);
	const [gifProgress, setGifProgress] = useState(0);
	const gifAbortRef = useRef<AbortController | null>(null);

	useEffect(() => {
		return () => gifAbortRef.current?.abort();
	}, []);

	const handleCoverSourceChange = ({ value }: { value: string }) => {
		if (value === "image") {
			coverInputRef.current?.click();
			return;
		}
		if (value === "none" || value === "playhead") {
			setCoverSource(value);
		}
	};

	const handleCoverSourceValueChange = (value: string) => {
		handleCoverSourceChange({ value });
	};

	const handleCoverImageChange = async ({
		file,
	}: {
		file: File | undefined;
	}) => {
		if (!file) return;

		if (!isCoverImageType({ mimeType: file.type })) {
			toast.error("Choose a JPG, PNG or WebP image.");
			return;
		}

		try {
			const image = await createImageBitmap(file);
			const size = coverSize({
				width: image.width,
				height: image.height,
			});
			const canvas = document.createElement("canvas");
			canvas.width = size.width;
			canvas.height = size.height;
			const context = canvas.getContext("2d");
			if (!context) {
				throw new Error("That image could not be read");
			}
			context.drawImage(image, 0, 0, size.width, size.height);
			image.close();

			if (file.type === "image/png") {
				const blob = await captureCoverFromCanvas({
					canvas,
					mimeType: "image/png",
				});
				setCoverImage({ blob, extension: "png", name: file.name });
			} else {
				const blob = await captureCoverFromCanvas({ canvas });
				setCoverImage({ blob, extension: "jpg", name: file.name });
			}

			setCoverSource("image");
		} catch (error) {
			toast.error("That image could not be read.");
			console.error(error);
		}
	};

	const handleCoverInputChange = ({ target }: { target: HTMLInputElement }) => {
		const file = target.files?.[0];
		target.value = "";
		void handleCoverImageChange({ file });
	};

	/**
	 * The one-frame canvas path shared by the cover and the GIF: make a 2D
	 * canvas of a frame's size, then let the caller paint that frame onto it.
	 */
	const renderFrameCanvas = async ({
		width,
		height,
		paint,
	}: {
		width: number;
		height: number;
		paint: ({
			context,
		}: {
			context: CanvasRenderingContext2D;
		}) => Promise<void> | void;
	}): Promise<HTMLCanvasElement> => {
		const canvas = document.createElement("canvas");
		canvas.width = width;
		canvas.height = height;
		const context = canvas.getContext("2d");
		if (!context) {
			throw new Error("That frame could not be made into an image");
		}
		await paint({ context });
		return canvas;
	};

	const capturePlayheadCover = async (): Promise<Blob> => {
		const project = editor.project.getActive();

		if (!project) {
			throw new Error("No project to capture");
		}

		if (editor.timeline.getTotalDuration() === 0) {
			throw new Error("Project is empty");
		}

		const playheadTime = editor.playback.getCurrentTime();
		const lastFrameTime = editor.timeline.getLastFrameTime();
		const clampedTime =
			playheadTime > lastFrameTime ? lastFrameTime : playheadTime;

		const clipsAtPlayhead = editor.timeline.getElementsWithTracks({
			elements: getElementsAtTime({
				tracks: editor.scenes.getActiveScene().tracks,
				time: clampedTime,
			}),
		});
		const element = clipsAtPlayhead.find(
			(clip) => clip.element.type === "video",
		)?.element;
		if (!element || !hasMediaId(element)) {
			throw new Error("Move the playhead over a video clip");
		}

		const plan = planFreezeFrame({
			element,
			playheadTime: clampedTime,
		});
		if (!plan.ok) {
			throw new Error(FREEZE_REFUSALS[plan.reason]);
		}

		const mediaAsset = editor.media
			.getAssets()
			.find((asset) => asset.id === element.mediaId);
		if (!mediaAsset) {
			throw new Error("The media for this clip is not available.");
		}

		const frame = await grabVideoFrame({
			file: mediaAsset.file,
			seconds: plan.sourceSeconds,
		});

		const bitmap = await createImageBitmap(frame);
		const size = coverSize({
			width: bitmap.width,
			height: bitmap.height,
		});
		const canvas = await renderFrameCanvas({
			width: size.width,
			height: size.height,
			paint: ({ context }) => {
				context.drawImage(bitmap, 0, 0, size.width, size.height);
			},
		});
		bitmap.close();

		return captureCoverFromCanvas({ canvas });
	};

	const downloadCover = async ({ projectName }: { projectName: string }) => {
		if (coverSource === "playhead") {
			const blob = await capturePlayheadCover();
			downloadBuffer({
				buffer: await blob.arrayBuffer(),
				filename: coverFileName({ projectName, extension: "jpg" }),
				mimeType: "image/jpeg",
			});
			return;
		}

		if (coverSource === "image" && coverImage) {
			downloadBuffer({
				buffer: await coverImage.blob.arrayBuffer(),
				filename: coverFileName({
					projectName,
					extension: coverImage.extension,
				}),
				mimeType: coverImage.blob.type,
			});
		}
	};

	const selectedExportRange = (): ExportRange | undefined => {
		if (rangeChoice !== "selected") return undefined;

		const selection = selectionExportRange({
			elements: editor.timeline
				.getElementsWithTracks({ elements: selectedElements })
				.map(({ element }) => element),
		});
		if (!selection) return undefined;

		return (
			clampExportRange({
				range: selection,
				totalDuration: editor.timeline.getTotalDuration(),
			}) ?? undefined
		);
	};

	/** One canvas renderer per GIF run, drawing frames through the preview tree. */
	const createGifFrameRenderer = (): (({
		seconds,
	}: {
		seconds: number;
	}) => Promise<HTMLCanvasElement>) => {
		const project = editor.project.getActive();
		const renderTree = editor.renderer.getRenderTree();
		if (!project || !renderTree) {
			throw new Error("Nothing to render");
		}

		const { canvasSize, fps } = project.settings;
		const renderer = new CanvasRenderer({
			width: canvasSize.width,
			height: canvasSize.height,
			fps,
		});

		return async ({ seconds }) => {
			const time = mediaTime({
				ticks: Math.max(0, Math.round(seconds * TICKS_PER_SECOND)),
			});

			return renderFrameCanvas({
				width: canvasSize.width,
				height: canvasSize.height,
				paint: async ({ context }) => {
					await renderer.render({ node: renderTree, time });
					context.drawImage(
						renderer.getOutputCanvas(),
						0,
						0,
						canvasSize.width,
						canvasSize.height,
					);
				},
			});
		};
	};

	const handleDownloadGif = async () => {
		if (!activeProject) return;

		const range =
			rangeChoice === "selected"
				? selectionExportRange({
						elements: editor.timeline
							.getElementsWithTracks({ elements: selectedElements })
							.map(({ element }) => element),
					})
				: null;
		const startSeconds = range ? mediaTimeToSeconds({ time: range.start }) : 0;
		const durationTicks = range
			? range.end - range.start
			: editor.timeline.getTotalDuration();
		const durationSeconds = durationTicks / TICKS_PER_SECOND;
		const { canvasSize } = activeProject.settings;
		const plan = gifPlan({
			width: canvasSize.width,
			height: canvasSize.height,
			durationSeconds,
		});
		const fileBase = exportFileBase({
			typed: fileName,
			projectName: activeProject.metadata.name,
		});

		const controller = new AbortController();
		gifAbortRef.current = controller;
		setGifProgress(0);
		setIsMakingGif(true);

		try {
			const blob = await renderGif({
				renderFrameToCanvas: createGifFrameRenderer(),
				plan,
				startSeconds,
				onProgress: ({ progress }) => setGifProgress(progress),
				signal: controller.signal,
			});

			downloadBuffer({
				buffer: await blob.arrayBuffer(),
				filename: `${fileBase}.gif`,
				mimeType: "image/gif",
			});

			toast.success("GIF saved", {
				description:
					durationSeconds > 15 ? "Shows the first 15 seconds" : undefined,
			});
		} catch (error) {
			if (!controller.signal.aborted) {
				toast.error("Could not make the GIF");
				console.error(error);
			}
		} finally {
			if (gifAbortRef.current === controller) {
				gifAbortRef.current = null;
			}
			setIsMakingGif(false);
		}
	};

	const handleExport = async () => {
		if (!activeProject) return;

		const result = await editor.project.export({
			options: {
				format,
				quality,
				resolution,
				fps: exportFrameRateFor({
					choice: frameRateChoice,
					projectFps: activeProject.settings.fps,
				}),
				includeAudio: shouldIncludeAudio,
				reduceHiss: shouldIncludeAudio && shouldReduceHiss,
				evenOutVolume: shouldIncludeAudio && shouldEvenOutVolume,
				range: selectedExportRange(),
				splitView: shouldSplitView,
			},
		});

		if (result.cancelled) {
			editor.project.clearExportState();
			return;
		}

		if (result.success && result.buffer) {
			const downloadName = `${exportFileBase({
				typed: fileName,
				projectName: activeProject.metadata.name,
			})}${getExportFileExtension({ format })}`;
			downloadBuffer({
				buffer: result.buffer,
				filename: shouldSplitView
					? splitViewFileName({ name: downloadName })
					: downloadName,
				mimeType: getExportMimeType({ format }),
			});

			if (coverSource !== "none") {
				try {
					await downloadCover({
						projectName: exportFileBase({
							typed: fileName,
							projectName: activeProject.metadata.name,
						}),
					});
				} catch (error) {
					toast.error("The cover image could not be saved.");
					console.error(error);
				}
			}

			editor.project.clearExportState();
			onOpenChange(false);
		}
	};

	const handleCancel = () => {
		editor.project.cancelExport();
	};

	const handleTimelineFile = (kind: TimelineFileKind) => {
		if (!activeProject) return;

		try {
			const file = buildTimelineFile({
				kind,
				project: activeProject,
				scene: editor.scenes.getActiveScene(),
				mediaAssets: editor.media.getAssets(),
			});

			downloadBuffer({
				buffer: new TextEncoder().encode(file.text).buffer as ArrayBuffer,
				filename: file.filename,
				mimeType: file.mimeType,
			});

			if (file.warnings.length === 0) {
				toast.success(`${TIMELINE_FILE_LABELS[kind]} file saved`);
			} else {
				toast.warning(
					`${TIMELINE_FILE_LABELS[kind]} file saved with ${file.warnings.length} note${file.warnings.length === 1 ? "" : "s"}`,
					{ description: file.warnings.slice(0, 3).join(" ") },
				);
			}
		} catch (error) {
			toast.error("Could not save the timeline file.");
			console.error(error);
		}
	};

	const handleProjectPack = () => {
		if (!activeProject) return;

		try {
			const pack = buildProjectPack({
				project: activeProject,
				scene: editor.scenes.getActiveScene(),
				mediaAssets: editor.media.getAssets(),
			});

			downloadBuffer({
				buffer: pack.bytes.buffer,
				filename: pack.filename,
				mimeType: "application/zip",
			});

			if (pack.warnings.length === 0) {
				toast.success("Project pack saved");
			} else {
				toast.warning(
					`Project pack saved with ${pack.warnings.length} note${pack.warnings.length === 1 ? "" : "s"}`,
					{ description: pack.warnings.slice(0, 3).join(" ") },
				);
			}
		} catch (error) {
			toast.error("Could not save the project pack.");
			console.error(error);
		}
	};

	const handleCaptionFile = ({ kind }: { kind: "srt" | "vtt" }) => {
		if (!activeProject) return;

		try {
			const lines = captionLinesFromTracks({
				tracks: editor.scenes.getActiveScene().tracks,
			});

			if (lines.length === 0) {
				toast.info("No captions to save. Add captions first.");
				return;
			}

			const text = kind === "srt" ? writeSrt({ lines }) : writeVtt({ lines });

			downloadBuffer({
				buffer: new TextEncoder().encode(text).buffer as ArrayBuffer,
				filename: `${safeFileBase(activeProject.metadata.name)}.${kind}`,
				mimeType: kind === "srt" ? "application/x-subrip" : "text/vtt",
			});

			toast.success(
				`${kind === "srt" ? "SRT" : "WebVTT"} captions saved (${lines.length})`,
			);
		} catch (error) {
			toast.error("Could not save the captions.");
			console.error(error);
		}
	};

	const handleCopyCaptionText = async () => {
		if (!activeProject) return;

		try {
			const lines = captionLinesFromTracks({
				tracks: editor.scenes.getActiveScene().tracks,
			});

			if (lines.length === 0) {
				toast.info("No captions to copy. Add captions first.");
				return;
			}

			await navigator.clipboard.writeText(writePlainText({ lines }));
			toast.success(
				`Copied ${lines.length} caption${lines.length === 1 ? "" : "s"}`,
			);
		} catch (error) {
			toast.error("Could not copy the captions.");
			console.error(error);
		}
	};

	const handleDownloadCaptionText = () => {
		if (!activeProject) return;

		try {
			const lines = captionLinesFromTracks({
				tracks: editor.scenes.getActiveScene().tracks,
			});

			if (lines.length === 0) {
				toast.info("No captions to save. Add captions first.");
				return;
			}

			downloadBuffer({
				buffer: new TextEncoder().encode(`${writePlainText({ lines })}\n`)
					.buffer as ArrayBuffer,
				filename: captionsTextFileName({
					base: safeFileBase(activeProject.metadata.name),
				}),
				mimeType: "text/plain",
			});

			toast.success(
				`Saved ${lines.length} caption${lines.length === 1 ? "" : "s"}`,
			);
		} catch (error) {
			toast.error("Could not save the captions.");
			console.error(error);
		}
	};

	const buildChapters = () => {
		const scene = editor.scenes.getActiveScene();
		const totalSeconds = editor.timeline.getTotalDuration() / 120_000;
		return chaptersFromBookmarks({
			bookmarks: scene.bookmarks.map((bookmark) => ({
				time: bookmark.time / 120_000,
				note: bookmark.note,
			})),
			totalSeconds,
		});
	};

	const handleCopyChapters = async () => {
		try {
			const { lines, warnings } = buildChapters();

			if (lines.length === 0) {
				toast.info(warnings[0]);
				return;
			}

			await navigator.clipboard.writeText(lines.join("\n"));
			toast.success(`Copied ${lines.length} chapters`);
			if (warnings.length > 0) {
				toast.warning(warnings.join(" "));
			}
		} catch (error) {
			toast.error("Could not copy the chapters.");
			console.error(error);
		}
	};

	const handleDownloadChapters = () => {
		if (!activeProject) return;

		try {
			const { lines, warnings } = buildChapters();

			if (lines.length === 0) {
				toast.info(warnings[0]);
				return;
			}

			downloadBuffer({
				buffer: new TextEncoder().encode(`${lines.join("\n")}\n`)
					.buffer as ArrayBuffer,
				filename: chaptersFileName({
					base: safeFileBase(activeProject.metadata.name),
				}),
				mimeType: "text/plain",
			});

			toast.success(`Saved ${lines.length} chapters`);
			if (warnings.length > 0) {
				toast.warning(warnings.join(" "));
			}
		} catch (error) {
			toast.error("Could not save the chapters.");
			console.error(error);
		}
	};

	const handleDownloadBookmarksCsv = () => {
		if (!activeProject) return;

		try {
			const bookmarks = editor.scenes.getActiveScene().bookmarks;

			if (bookmarks.length === 0) {
				toast.info("No bookmarks to save. Add bookmarks first.");
				return;
			}

			downloadBuffer({
				buffer: new TextEncoder().encode(bookmarksCsv({ bookmarks }))
					.buffer as ArrayBuffer,
				filename: bookmarksCsvFileName({
					base: safeFileBase(activeProject.metadata.name),
				}),
				mimeType: "text/csv",
			});

			toast.success(`Saved ${bookmarks.length} bookmarks`);
		} catch (error) {
			toast.error("Could not save the bookmarks.");
			console.error(error);
		}
	};

	const handleDownloadReviewPage = () => {
		if (!activeProject) return;

		try {
			const fileBase = safeFileBase(activeProject.metadata.name);

			downloadBuffer({
				buffer: new TextEncoder().encode(
					reviewPageHtml({
						title: activeProject.metadata.name,
						videoFileName: `${fileBase}.mp4`,
						notes: editor.scenes.getActiveScene().bookmarks,
					}),
				).buffer as ArrayBuffer,
				filename: `${fileBase}-review.html`,
				mimeType: "text/html",
			});

			toast.info(
				"Put it in the same folder as the exported video and send both.",
			);
		} catch (error) {
			toast.error("Could not save the review page.");
			console.error(error);
		}
	};

	const handleDownloadPresentationPage = () => {
		if (!activeProject) return;

		try {
			const fileBase = safeFileBase(activeProject.metadata.name);

			downloadBuffer({
				buffer: new TextEncoder().encode(
					presentationPageHtml({
						title: activeProject.metadata.name,
						videoFileName: `${fileBase}.mp4`,
						chapters: editor.scenes.getActiveScene().bookmarks,
					}),
				).buffer as ArrayBuffer,
				filename: `${fileBase}-presentation.html`,
				mimeType: "text/html",
			});
		} catch (error) {
			toast.error("Could not save the presentation page.");
			console.error(error);
		}
	};

	const handleCommentsFileChange = async ({
		file,
	}: {
		file: File | undefined;
	}) => {
		if (!file) return;

		try {
			const { bookmarks, skipped } = parseBookmarksCsv({
				text: await file.text(),
			});

			if (bookmarks.length === 0) {
				toast.info("No comments found in that file.");
				return;
			}

			editor.command.execute({
				command: new ImportBookmarksCommand({ bookmarks }),
			});

			const added = `Added ${bookmarks.length} comment${
				bookmarks.length === 1 ? "" : "s"
			}`;
			toast.success(skipped > 0 ? `${added}, skipped ${skipped}` : added);
		} catch (error) {
			toast.error("Could not read that file.");
			console.error(error);
		}
	};

	const handleCommentsInputChange = ({
		target,
	}: {
		target: HTMLInputElement;
	}) => {
		const file = target.files?.[0];
		target.value = "";
		void handleCommentsFileChange({ file });
	};

	return (
		<PopoverContent className="bg-background mr-4 flex w-80 flex-col p-0">
			{exportResult && !exportResult.success ? (
				<ExportError
					error={exportResult.error || "Unknown error occurred"}
					onRetry={handleExport}
				/>
			) : (
				<>
					<div className="flex items-center justify-between p-3 border-b">
						<h3 className="font-medium text-sm">
							{isExporting ? "Exporting project" : "Export project"}
						</h3>
					</div>

					<div className="flex flex-col gap-4">
						{!isExporting && (
							<>
								<div className="flex flex-col gap-1.5 px-3 pt-3">
									<Label htmlFor="export-file-name">Name</Label>
									<Input
										id="export-file-name"
										value={fileName}
										onChange={(event) => setFileName(event.target.value)}
										placeholder={activeProject?.metadata.name ?? "Untitled"}
										aria-label="Export file name"
									/>
								</div>
								<SectionField label="Range" className="px-3">
									<div className="flex gap-2">
										<Button
											variant={rangeChoice === "whole" ? "default" : "outline"}
											size="sm"
											className="h-8 flex-1 text-xs"
											aria-pressed={rangeChoice === "whole"}
											onClick={() => setRangeChoice("whole")}
										>
											Whole video
										</Button>
										<Button
											variant={
												rangeChoice === "selected" ? "default" : "outline"
											}
											size="sm"
											className="h-8 flex-1 text-xs"
											aria-pressed={rangeChoice === "selected"}
											disabled={!hasSelection}
											title={hasSelection ? undefined : "Select clips first"}
											onClick={() => setRangeChoice("selected")}
										>
											Selected clips
										</Button>
									</div>
								</SectionField>
								<div className="flex items-center justify-between px-3">
									<Label htmlFor="split-view">
										Split view (before | after)
									</Label>
									<Switch
										id="split-view"
										checked={shouldSplitView}
										onCheckedChange={setShouldSplitView}
									/>
								</div>
								<div className="flex flex-col gap-1.5 px-3">
									<Label>Cover</Label>
									<RadioGroup
										value={coverSource}
										onValueChange={handleCoverSourceValueChange}
									>
										<div className="flex items-center space-x-2">
											<RadioGroupItem value="none" id="cover-none" />
											<Label htmlFor="cover-none">None</Label>
										</div>
										<div className="flex items-center space-x-2">
											<RadioGroupItem value="playhead" id="cover-playhead" />
											<Label htmlFor="cover-playhead">Frame at playhead</Label>
										</div>
										<div className="flex items-center space-x-2">
											<RadioGroupItem value="image" id="cover-image" />
											<Label htmlFor="cover-image">Choose image…</Label>
										</div>
									</RadioGroup>
									{coverSource === "image" && coverImage && (
										<p className="text-muted-foreground truncate text-xs">
											{coverImage.name}
										</p>
									)}
									<input
										ref={coverInputRef}
										type="file"
										accept="image/jpeg,image/png,image/webp"
										className="hidden"
										aria-label="Choose a cover image"
										onChange={handleCoverInputChange}
									/>
								</div>
								<div className="flex flex-col">
									<Section
										collapsible
										defaultOpen={false}
										showTopBorder={false}
									>
										<SectionHeader>
											<SectionTitle>Format</SectionTitle>
										</SectionHeader>
										<SectionContent>
											<RadioGroup
												value={format}
												onValueChange={(value) => {
													if (isExportFormat(value)) {
														setFormat(value);
													}
												}}
											>
												<div className="flex items-center space-x-2">
													<RadioGroupItem value="mp4" id="mp4" />
													<Label htmlFor="mp4">
														MP4 (H.264) - Better compatibility
													</Label>
												</div>
												<div className="flex items-center space-x-2">
													<RadioGroupItem value="mov" id="mov" />
													<Label htmlFor="mov">
														MOV (H.264) - For Final Cut, Premiere and iPhone
													</Label>
												</div>
												<div className="flex items-center space-x-2">
													<RadioGroupItem value="webm" id="webm" />
													<Label htmlFor="webm">
														WebM (VP9) - Smaller file size
													</Label>
												</div>
											</RadioGroup>
										</SectionContent>
									</Section>

									<Section collapsible defaultOpen={false}>
										<SectionHeader>
											<SectionTitle>Resolution</SectionTitle>
										</SectionHeader>
										<SectionContent>
											<RadioGroup
												value={resolution}
												onValueChange={(value) => {
													if (isExportResolution(value)) {
														setResolution(value);
													}
												}}
											>
												{EXPORT_RESOLUTION_VALUES.map((value) => (
													<div
														className="flex items-center space-x-2"
														key={value}
													>
														<RadioGroupItem
															value={value}
															id={`resolution-${value}`}
														/>
														<Label htmlFor={`resolution-${value}`}>
															{EXPORT_RESOLUTION_LABELS[value]}
														</Label>
													</div>
												))}
											</RadioGroup>
										</SectionContent>
									</Section>

									<Section collapsible defaultOpen={false}>
										<SectionHeader>
											<SectionTitle>Frame rate</SectionTitle>
										</SectionHeader>
										<SectionContent>
											<RadioGroup
												value={frameRateChoice}
												onValueChange={(value) => {
													if (isExportFrameRateChoice(value)) {
														setFrameRateChoice(value);
													}
												}}
											>
												{EXPORT_FRAME_RATE_VALUES.map((value) => (
													<div
														className="flex items-center space-x-2"
														key={value}
													>
														<RadioGroupItem
															value={value}
															id={`frame-rate-${value}`}
														/>
														<Label htmlFor={`frame-rate-${value}`}>
															{EXPORT_FRAME_RATE_LABELS[value]}
														</Label>
													</div>
												))}
											</RadioGroup>
										</SectionContent>
									</Section>

									<Section collapsible defaultOpen={false}>
										<SectionHeader>
											<SectionTitle>Quality</SectionTitle>
										</SectionHeader>
										<SectionContent>
											<RadioGroup
												value={quality}
												onValueChange={(value) => {
													if (isExportQuality(value)) {
														setQuality(value);
													}
												}}
											>
												<div className="flex items-center space-x-2">
													<RadioGroupItem value="low" id="low" />
													<Label htmlFor="low">Low - Smallest file size</Label>
												</div>
												<div className="flex items-center space-x-2">
													<RadioGroupItem value="medium" id="medium" />
													<Label htmlFor="medium">Medium - Balanced</Label>
												</div>
												<div className="flex items-center space-x-2">
													<RadioGroupItem value="high" id="high" />
													<Label htmlFor="high">High - Recommended</Label>
												</div>
												<div className="flex items-center space-x-2">
													<RadioGroupItem value="very_high" id="very_high" />
													<Label htmlFor="very_high">
														Very high - Largest file size
													</Label>
												</div>
											</RadioGroup>
										</SectionContent>
									</Section>

									<Section collapsible defaultOpen={false}>
										<SectionHeader>
											<SectionTitle>Audio</SectionTitle>
										</SectionHeader>
										<SectionContent>
											<div className="flex flex-col gap-2">
												<div className="flex items-center space-x-2">
													<Checkbox
														id="include-audio"
														checked={shouldIncludeAudio}
														onCheckedChange={(checked) =>
															setShouldIncludeAudio(!!checked)
														}
													/>
													<Label htmlFor="include-audio">
														Include audio in export
													</Label>
												</div>
												<div className="flex items-center space-x-2">
													<Checkbox
														id="reduce-hiss"
														checked={shouldReduceHiss}
														disabled={!shouldIncludeAudio}
														onCheckedChange={(checked) =>
															setShouldReduceHiss(!!checked)
														}
													/>
													<Label htmlFor="reduce-hiss">
														Reduce background hiss
													</Label>
												</div>
												<div className="flex items-center space-x-2">
													<Checkbox
														id="even-out-volume"
														checked={shouldEvenOutVolume}
														disabled={!shouldIncludeAudio}
														onCheckedChange={(checked) =>
															setShouldEvenOutVolume(!!checked)
														}
													/>
													<Label htmlFor="even-out-volume">
														Even out loud and quiet parts
													</Label>
												</div>
											</div>
										</SectionContent>
									</Section>

									<Section collapsible defaultOpen={false}>
										<SectionHeader>
											<SectionTitle>Timeline file</SectionTitle>
										</SectionHeader>
										<SectionContent>
											<div className="flex flex-col gap-2">
												<p className="text-muted-foreground text-xs">
													Open this edit in another editor. Media files are not
													included.
												</p>
												<div className="flex gap-2">
													<Button
														variant="outline"
														size="sm"
														className="h-8 flex-1 text-xs"
														onClick={() => handleTimelineFile("otio")}
													>
														OpenTimelineIO
													</Button>
													<Button
														variant="outline"
														size="sm"
														className="h-8 flex-1 text-xs"
														onClick={() => handleTimelineFile("fcpxml")}
													>
														Final Cut Pro XML
													</Button>
												</div>
												<Button
													variant="outline"
													size="sm"
													className="h-8 w-full text-xs"
													onClick={() => handleTimelineFile("edl")}
												>
													EDL (Resolve, Premiere)
												</Button>
												<Button
													variant="outline"
													size="sm"
													className="h-8 w-full text-xs"
													onClick={() => handleTimelineFile("xmeml")}
												>
													Premiere / Resolve XML
												</Button>
												<Button
													variant="outline"
													size="sm"
													className="h-8 w-full text-xs"
													onClick={handleProjectPack}
												>
													Project pack (.zip)
												</Button>
											</div>
										</SectionContent>
									</Section>

									<Section collapsible defaultOpen={false}>
										<SectionHeader>
											<SectionTitle>Captions</SectionTitle>
										</SectionHeader>
										<SectionContent>
											<div className="flex flex-col gap-2">
												<p className="text-muted-foreground text-xs">
													Save the captions as a subtitle file for YouTube,
													players and other editors.
												</p>
												<div className="flex gap-2">
													<Button
														variant="outline"
														size="sm"
														className="h-8 flex-1 text-xs"
														onClick={() => handleCaptionFile({ kind: "srt" })}
													>
														SRT
													</Button>
													<Button
														variant="outline"
														size="sm"
														className="h-8 flex-1 text-xs"
														onClick={() => handleCaptionFile({ kind: "vtt" })}
													>
														WebVTT
													</Button>
													<Button
														variant="outline"
														size="sm"
														className="h-8 flex-1 text-xs"
														onClick={handleCopyCaptionText}
													>
														Copy text
													</Button>
												</div>
												<Button
													variant="outline"
													size="sm"
													className="h-8 w-full text-xs"
													onClick={handleDownloadCaptionText}
												>
													Download .txt
												</Button>
											</div>
										</SectionContent>
									</Section>

									<Section collapsible defaultOpen={false}>
										<SectionHeader>
											<SectionTitle>Chapters</SectionTitle>
										</SectionHeader>
										<SectionContent>
											<div className="flex flex-col gap-2">
												<p className="text-muted-foreground text-xs">
													Copy the bookmarks as YouTube chapters for the video
													description.
												</p>
												<div className="flex gap-2">
													<Button
														variant="outline"
														size="sm"
														className="h-8 flex-1 text-xs"
														onClick={handleCopyChapters}
													>
														Copy chapters
													</Button>
													<Button
														variant="outline"
														size="sm"
														className="h-8 flex-1 text-xs"
														onClick={handleDownloadChapters}
													>
														Download .txt
													</Button>
												</div>
												<Button
													variant="outline"
													size="sm"
													className="h-8 w-full text-xs"
													onClick={handleDownloadBookmarksCsv}
												>
													Download bookmarks (.csv)
												</Button>
												<Button
													variant="outline"
													size="sm"
													className="h-8 w-full text-xs"
													onClick={handleDownloadReviewPage}
												>
													Review page (.html)
												</Button>
												<Button
													variant="outline"
													size="sm"
													className="h-8 w-full text-xs"
													onClick={handleDownloadPresentationPage}
												>
													Presentation page (.html)
												</Button>
												<Button
													variant="outline"
													size="sm"
													className="h-8 w-full text-xs"
													onClick={() => commentsInputRef.current?.click()}
												>
													Import comments (.csv)
												</Button>
												<input
													ref={commentsInputRef}
													type="file"
													accept=".csv"
													className="hidden"
													aria-label="Choose a comments CSV"
													onChange={handleCommentsInputChange}
												/>
											</div>
										</SectionContent>
									</Section>
								</div>

								<div className="px-3">
									<Button
										variant="outline"
										size="sm"
										className="h-8 w-full text-xs"
										onClick={handleDownloadGif}
										disabled={isMakingGif}
									>
										{isMakingGif
											? `Making GIF... ${Math.round(gifProgress * 100)}%`
											: "Download GIF"}
									</Button>
								</div>

								<div className="p-3 pt-0">
									<Button onClick={handleExport} className="w-full gap-2">
										<Download className="size-4" />
										Export
									</Button>
								</div>
							</>
						)}

						{isExporting && (
							<div className="space-y-4 p-3">
								<div className="flex flex-col gap-2">
									<div className="flex items-center justify-between text-center">
										<p className="text-muted-foreground text-sm">
											{Math.round(progress * 100)}%
										</p>
										<p className="text-muted-foreground text-sm">100%</p>
									</div>
									<Progress value={progress * 100} className="w-full" />
								</div>

								<Button
									variant="outline"
									className="w-full rounded-md"
									onClick={handleCancel}
								>
									Cancel
								</Button>
							</div>
						)}
					</div>
				</>
			)}
		</PopoverContent>
	);
}

function ExportError({
	error,
	onRetry,
}: {
	error: string;
	onRetry: () => void;
}) {
	const [copied, setCopied] = useState(false);

	const handleCopy = async () => {
		await navigator.clipboard.writeText(error);
		setCopied(true);
		setTimeout(() => setCopied(false), 1000);
	};

	return (
		<div className="space-y-4 p-3">
			<div className="flex flex-col gap-1.5">
				<p className="text-destructive text-sm font-medium">Export failed</p>
				<p className="text-muted-foreground text-xs">{error}</p>
			</div>

			<div className="flex gap-2">
				<Button
					variant="outline"
					size="sm"
					className="h-8 flex-1 text-xs"
					onClick={handleCopy}
				>
					{copied ? <Check className="text-constructive" /> : <Copy />}
					Copy
				</Button>
				<Button
					variant="outline"
					size="sm"
					className="h-8 flex-1 text-xs"
					onClick={onRetry}
				>
					<RotateCcw />
					Retry
				</Button>
			</div>
		</div>
	);
}
