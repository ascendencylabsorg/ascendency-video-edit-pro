import type { EditorCore } from "@/core";
import {
	BatchCommand,
	type Command,
	UpdateElementsCommand,
	UpdateProjectSettingsCommand,
	UpsertKeyframeCommand,
} from "@/commands";
import { loadVideoElement } from "@/media-index/analyse-video";
import { sampleFrames, videoFrameSource } from "@/media-index/sample-frames";
import { planSampleTimes, sampleSize } from "@/media-index/sample-times";
import { segmentPerson } from "@/services/segmentation/person-segmentation";
import { getClipTimeAtSourceTime, getSourceTimeAtClipTime } from "@/retime";
import { findTrackInSceneTracks, type VideoElement } from "@/timeline";
import { clamp } from "@/utils/math";
import { mediaTime, TICKS_PER_SECOND } from "@/wasm";
import {
	ASPECTS,
	cropWindow,
	fillGaps,
	maskCentroid,
	type ReframeAspect,
	solvePath,
} from "./path";

/**
 * Auto reframe: keep the subject in frame when the aspect ratio changes.
 *
 * The method is Google AutoFlip's (mediapipe/examples/desktop/autoflip,
 * Apache-2.0): detect the salient subject on sparse frames, solve a smooth
 * camera path, then crop along it. Subject detection is the app's existing
 * MediaPipe selfie segmentation, so no new model is added.
 *
 * Shot splitting: `media-index/shot-list.ts` only lays shots out from cut
 * times it is given, with no detector for sampled frames, so the whole clip is
 * treated as one shot here.
 */

/** Frames analysed per second of clip. */
const SAMPLE_FPS = 5;
/** Width every analysed frame is drawn at. */
const SAMPLE_WIDTH = 256;
/** Smallest canvas side a reframe may produce. */
const MIN_CANVAS_SIDE = 2;
/** How much of the progress bar frame sampling owns; detection takes the rest. */
const SAMPLING_PROGRESS_SHARE = 0.5;

/** The canvas size for a target aspect, keeping the current height. */
function canvasSizeForAspect({
	canvasSize,
	aspect,
}: {
	canvasSize: { width: number; height: number };
	aspect: ReframeAspect;
}): { width: number; height: number } {
	const height = Math.max(MIN_CANVAS_SIDE, canvasSize.height);
	const width = Math.max(
		MIN_CANVAS_SIDE,
		2 * Math.round((height * ASPECTS[aspect]) / 2),
	);
	return { width, height };
}

/** Seconds of source the clip actually shows, honouring its speed change. */
function visibleSourceSeconds({ element }: { element: VideoElement }): number {
	return getSourceTimeAtClipTime({
		clipTime: element.duration / TICKS_PER_SECOND,
		retime: element.retime,
	});
}

/**
 * The uniform transform scale that makes the source exactly as tall as the
 * canvas. Rendering starts from a contain fit, so the scale is measured
 * against that.
 */
function fillScale({
	canvasSize,
	sourceSize,
}: {
	canvasSize: { width: number; height: number };
	sourceSize: { width: number; height: number };
}): number {
	const containScale = Math.min(
		canvasSize.width / sourceSize.width,
		canvasSize.height / sourceSize.height,
	);
	return canvasSize.height / (sourceSize.height * containScale);
}

/**
 * Horizontal offset, in canvas pixels, that puts the crop window's centre at
 * the canvas centre. The window fills the canvas, so the picture is
 * canvasWidth / windowWidth wide on screen.
 */
function cropOffsetX({
	windowCentre,
	windowWidth,
	canvasWidth,
}: {
	windowCentre: number;
	windowWidth: number;
	canvasWidth: number;
}): number {
	const renderedWidth = canvasWidth / windowWidth;
	return -(windowCentre - 0.5) * renderedWidth;
}

/** Per-frame subject centres, one per sampled time, null where none was found. */
async function detectCentres({
	frames,
	width,
	height,
	signal,
	onProgress,
}: {
	frames: Uint8ClampedArray[];
	width: number;
	height: number;
	signal?: AbortSignal;
	onProgress?: (fraction: number) => void;
}): Promise<(number | null)[]> {
	const canvas = new OffscreenCanvas(width, height);
	const context = canvas.getContext("2d", { willReadFrequently: true });
	if (!context) throw new Error("Auto reframe needs a 2D canvas");

	const points: (number | null)[] = [];
	for (let index = 0; index < frames.length; index++) {
		if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
		context.putImageData(
			new ImageData(new Uint8ClampedArray(frames[index]), width, height),
			0,
			0,
		);
		const mask = await segmentPerson({ source: canvas, width, height });
		points.push(maskCentroid({ mask })?.x ?? null);
		onProgress?.((index + 1) / frames.length);
	}
	return points;
}

export interface ReframeResult {
	/** How many position samples the solved path had. */
	samples: number;
	/** How many shots were reframed (always one, see the module comment). */
	shots: number;
}

/**
 * Reframes one video clip into `aspect`, writing the pan as position keyframes
 * in a single undo step, and optionally resizing the project canvas first.
 * Throws on abort (a DOMException named "AbortError") and on unusable clips.
 */
export async function reframeClip({
	editor,
	trackId,
	elementId,
	aspect,
	changeCanvas = true,
	signal,
	onProgress,
}: {
	editor: EditorCore;
	trackId: string;
	elementId: string;
	aspect: ReframeAspect;
	changeCanvas?: boolean;
	signal?: AbortSignal;
	onProgress?: (fraction: number) => void;
}): Promise<ReframeResult> {
	const track = findTrackInSceneTracks({
		tracks: editor.scenes.getActiveScene().tracks,
		trackId,
	});
	const element = track?.elements.find(
		(candidate) => candidate.id === elementId,
	);
	if (!element || element.type !== "video") {
		throw new Error("Auto reframe works on video clips only.");
	}
	const asset = editor.media
		.getAssets()
		.find((candidate) => candidate.id === element.mediaId);
	if (!asset?.file) {
		throw new Error("The media for this clip is not available.");
	}

	const { video, dispose } = await loadVideoElement({ file: asset.file });
	try {
		const sourceSize = { width: video.videoWidth, height: video.videoHeight };
		if (!(sourceSize.width > 0 && sourceSize.height > 0)) {
			throw new Error("This video has no picture to reframe.");
		}
		const size = sampleSize({
			videoWidth: sourceSize.width,
			videoHeight: sourceSize.height,
			width: SAMPLE_WIDTH,
		});
		const trimStartSeconds = element.trimStart / TICKS_PER_SECOND;
		const spanSeconds = visibleSourceSeconds({ element });
		const lastSafeSeconds = Math.max(0, video.duration - 1 / SAMPLE_FPS);
		const times = planSampleTimes({
			duration: spanSeconds,
			fps: SAMPLE_FPS,
		}).map((offset) => Math.min(trimStartSeconds + offset, lastSafeSeconds));
		if (times.length === 0) {
			throw new Error("This clip is too short to auto reframe.");
		}

		const { frames } = await sampleFrames({
			source: videoFrameSource({ video, ...size }),
			times,
			signal,
			onProgress: (fraction) =>
				onProgress?.(fraction * SAMPLING_PROGRESS_SHARE),
		});
		const points = await detectCentres({
			frames,
			width: size.width,
			height: size.height,
			signal,
			onProgress: (fraction) =>
				onProgress?.(
					SAMPLING_PROGRESS_SHARE + fraction * (1 - SAMPLING_PROGRESS_SHARE),
				),
		});
		if (signal?.aborted) throw new DOMException("Aborted", "AbortError");

		const path = solvePath({ xs: fillGaps({ points }) });
		const sourceAspect = sourceSize.width / sourceSize.height;
		const targetAspect = ASPECTS[aspect];
		const currentCanvas = editor.project.getActive().settings.canvasSize;
		const canvasSize = changeCanvas
			? canvasSizeForAspect({ canvasSize: currentCanvas, aspect })
			: currentCanvas;
		const scale = fillScale({ canvasSize, sourceSize });

		const commands: Command[] = [
			new UpdateElementsCommand({
				updates: [
					{
						trackId,
						elementId,
						patch: {
							params: {
								...element.params,
								"transform.scaleX": scale,
								"transform.scaleY": scale,
								"transform.positionY": 0,
							},
						},
					},
				],
			}),
		];

		for (let index = 0; index < path.length; index++) {
			const window = cropWindow({
				centreX: path[index],
				sourceAspect,
				targetAspect,
			});
			const positionX = cropOffsetX({
				windowCentre: window.left + window.width / 2,
				windowWidth: window.width,
				canvasWidth: canvasSize.width,
			});
			const clipSeconds = getClipTimeAtSourceTime({
				sourceTime: times[index] - trimStartSeconds,
				retime: element.retime,
			});
			const localTicks = clamp({
				value: Math.round(clipSeconds * TICKS_PER_SECOND),
				min: 0,
				max: element.duration,
			});
			commands.push(
				new UpsertKeyframeCommand({
					trackId,
					elementId,
					propertyPath: "transform.positionX",
					// Keyframe times are clip-relative, like every other keyframe.
					time: mediaTime({ ticks: localTicks }),
					value: positionX,
					interpolation: "linear",
				}),
			);
		}

		if (changeCanvas) {
			commands.push(
				new UpdateProjectSettingsCommand({
					canvasSize,
					canvasSizeMode: "custom",
					lastCustomCanvasSize: canvasSize,
				}),
			);
		}

		editor.command.execute({ command: new BatchCommand(commands) });
		return { samples: path.length, shots: 1 };
	} finally {
		dispose();
	}
}
