"use client";

import { useRef, useState } from "react";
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
import { AddMediaAssetCommand } from "@/commands/media";
import { BatchCommand } from "@/commands";
import { AddTrackCommand, InsertElementCommand } from "@/commands/timeline";
import { processMediaAssets } from "@/media/processing";
import { loadVideoElement } from "@/media-index/analyse-video";
import { sampleFrames, videoFrameSource } from "@/media-index/sample-frames";
import { replaceElementFromFile } from "@/timeline/replace-from-file";
import {
	buildElementFromMedia,
	isRetimableElement,
	type ImageElement,
	type VideoElement,
} from "@/timeline";
import { FREEZE_FRAME_TICKS } from "@/timeline/freeze-frame";
import { getSourceTimeAtClipTime } from "@/retime";
import { mediaTime, TICKS_PER_SECOND, type MediaTime } from "@/wasm";
import { upscaleImage } from "@/services/upscale/upscaler";
import type { EditorCore } from "@/core";
import { DepthMapSection } from "@/depth/components/depth-map-section";

/** "photo.jpg" becomes "photo (upscaled 2x).png". */
export function upscaledName({ name }: { name: string }): string {
	const dot = name.lastIndexOf(".");
	const base = dot > 0 ? name.slice(0, dot) : name;
	return `${base} (upscaled 2x).png`;
}

/** Reads a whole image file at its natural size, so the model sees real pixels. */
export function readImageFile({ file }: { file: File }): Promise<ImageData> {
	return new Promise((resolve, reject) => {
		const image = new window.Image();
		const url = URL.createObjectURL(file);

		image.addEventListener("load", () => {
			try {
				const canvas = document.createElement("canvas");
				canvas.width = image.naturalWidth;
				canvas.height = image.naturalHeight;
				const context = canvas.getContext("2d", {
					willReadFrequently: true,
				});
				if (!context) throw new Error("Upscale needs a 2D canvas");
				context.drawImage(image, 0, 0);
				resolve(context.getImageData(0, 0, canvas.width, canvas.height));
			} catch (error) {
				reject(
					error instanceof Error
						? error
						: new Error("This image could not be read"),
				);
			} finally {
				URL.revokeObjectURL(url);
				image.remove();
			}
		});

		image.addEventListener("error", () => {
			URL.revokeObjectURL(url);
			image.remove();
			reject(new Error("This image could not be read"));
		});

		image.src = url;
	});
}

/** Encodes the upscaled pixels as a PNG File ready for the media library. */
export function encodePngFile({
	image,
	name,
}: {
	image: ImageData;
	name: string;
}): Promise<File> {
	return new Promise((resolve, reject) => {
		const canvas = document.createElement("canvas");
		canvas.width = image.width;
		canvas.height = image.height;
		const context = canvas.getContext("2d");
		if (!context) {
			reject(new Error("Upscale needs a 2D canvas"));
			return;
		}
		context.putImageData(image, 0, 0);
		canvas.toBlob((blob) => {
			if (!blob) {
				reject(new Error("The upscaled image could not be encoded"));
				return;
			}
			resolve(new File([blob], name, { type: "image/png" }));
		}, "image/png");
	});
}

/** The frame under the playhead, at full source size, through sampleFrames. */
export async function readVideoFrame({
	file,
	element,
	playhead,
	signal,
}: {
	file: File;
	element: VideoElement;
	playhead: MediaTime;
	signal: AbortSignal;
}): Promise<ImageData> {
	const clipTime = Math.max(
		0,
		Math.min(playhead - element.startTime, element.duration),
	);
	const retime = isRetimableElement(element) ? element.retime : undefined;
	const sourceTime = getSourceTimeAtClipTime({ clipTime, retime });
	const seconds = (element.trimStart + sourceTime) / TICKS_PER_SECOND;

	const { video, dispose } = await loadVideoElement({ file });
	try {
		const width = video.videoWidth;
		const height = video.videoHeight;
		const source = videoFrameSource({ video, width, height });
		const { frames } = await sampleFrames({
			source,
			times: [seconds],
			signal,
		});
		const frame = frames[0];
		if (!frame) throw new Error("That frame could not be read");
		return new ImageData(new Uint8ClampedArray(frame), width, height);
	} finally {
		dispose();
	}
}

/**
 * The clip's picture: the whole image file, or the video frame under the
 * playhead. Shared by the upscale and depth map sections.
 */
export function readClipPicture({
	file,
	element,
	playhead,
	signal,
}: {
	file: File;
	element: ImageElement | VideoElement;
	playhead: MediaTime;
	signal: AbortSignal;
}): Promise<ImageData> {
	return element.type === "image"
		? readImageFile({ file })
		: readVideoFrame({ file, element, playhead, signal });
}

/**
 * Adds a PNG as a brand-new image asset on its own video track above the clip,
 * so the source clip is never replaced. Returns false if the file could not be
 * processed into an asset.
 */
export async function addImageToProject({
	editor,
	projectId,
	element,
	playhead,
	file,
	name,
}: {
	editor: EditorCore;
	projectId: string;
	element: ImageElement | VideoElement;
	playhead: MediaTime;
	file: File;
	name: string;
}): Promise<boolean> {
	const [processed] = await processMediaAssets({ files: [file] });
	if (!processed) return false;

	const addCommand = new AddMediaAssetCommand({
		projectId,
		asset: processed,
	});

	// The still sits at the playhead, clamped inside the clip.
	const stillStart = mediaTime({
		ticks: Math.max(
			element.startTime,
			Math.min(playhead, element.startTime + element.duration),
		),
	});
	const stillElement = buildElementFromMedia({
		mediaId: addCommand.getAssetId(),
		mediaType: "image",
		name,
		duration: mediaTime({ ticks: FREEZE_FRAME_TICKS }),
		startTime: stillStart,
	});
	// A fresh video track sits directly above the source clip, so the new image
	// never lands on top of existing overlays.
	const addTrackCommand = new AddTrackCommand({ type: "video" });
	editor.command.execute({
		command: new BatchCommand([
			addCommand,
			addTrackCommand,
			new InsertElementCommand({
				element: stillElement,
				placement: {
					mode: "explicit",
					trackId: addTrackCommand.getTrackId(),
				},
			}),
		]),
	});

	return true;
}

export function UpscaleSection({
	element,
	trackId,
}: {
	element: ImageElement | VideoElement;
	trackId: string;
}) {
	const editor = useEditor();
	const [busy, setBusy] = useState(false);
	const [progress, setProgress] = useState(0);
	const abortRef = useRef<AbortController | null>(null);

	const run = async () => {
		setBusy(true);
		setProgress(0);
		const controller = new AbortController();
		abortRef.current = controller;

		try {
			const asset = editor.media
				.getAssets()
				.find((candidate) => candidate.id === element.mediaId);
			if (!asset) {
				toast.error("The media for this clip is not available.");
				return;
			}
			const project = editor.project.getActive();
			const playhead = editor.playback.getCurrentTime();

			const image = await readClipPicture({
				file: asset.file,
				element,
				playhead,
				signal: controller.signal,
			});

			const upscaled = await upscaleImage({
				image,
				signal: controller.signal,
				onProgress: setProgress,
			});
			const name = upscaledName({ name: asset.name });
			const file = await encodePngFile({ image: upscaled, name });

			if (element.type === "image") {
				// The replace-media path from #194/#198 already batches the new
				// asset with the clip retarget, so this stays one undo step.
				const replaced = await replaceElementFromFile({
					editor,
					trackId,
					element,
					file,
				});
				if (!replaced.ok) {
					toast.error(replaced.message);
					return;
				}
			} else {
				const added = await addImageToProject({
					editor,
					projectId: project.metadata.id,
					element,
					playhead,
					file,
					name,
				});
				if (!added) {
					toast.error("The upscaled image could not be added.");
					return;
				}
			}

			toast.success(`Upscaled to ${upscaled.width} x ${upscaled.height}`);
		} catch (error) {
			if (error instanceof DOMException && error.name === "AbortError") {
				toast.info("Upscale cancelled.");
				return;
			}
			toast.error(error instanceof Error ? error.message : "Upscale failed.");
		} finally {
			abortRef.current = null;
			setBusy(false);
		}
	};

	const isImage = element.type === "image";

	return (
		<>
			<Section collapsible sectionKey={`${element.id}:upscale`}>
				<SectionHeader>
					<SectionTitle>Upscale</SectionTitle>
				</SectionHeader>
				<SectionContent>
					<SectionFields>
						<p className="text-muted-foreground text-xs">
							{isImage
								? "Runs a 2x super-resolution model on this image and swaps the clip to the bigger file. Works up to 2048 px."
								: "Grabs the frame under the playhead, upscales it 2x and adds it as a 3 s clip on a track above."}
						</p>
						<div className="flex items-center gap-2">
							<Button
								variant="secondary"
								size="sm"
								disabled={busy}
								onClick={() => void run()}
							>
								{busy
									? `Upscaling… ${Math.round(progress * 100)}%`
									: isImage
										? "Upscale 2x"
										: "Upscale this frame"}
							</Button>
							{busy && (
								<Button
									variant="ghost"
									size="sm"
									onClick={() => abortRef.current?.abort()}
								>
									Cancel
								</Button>
							)}
						</div>
					</SectionFields>
				</SectionContent>
			</Section>
			<DepthMapSection element={element} trackId={trackId} />
		</>
	);
}
