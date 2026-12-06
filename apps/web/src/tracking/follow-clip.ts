/**
 * Makes a text clip follow an object in the video underneath it, the way
 * CapCut's "Text follows an object" does: track a patch of the video with
 * template matching, then write the object's path onto the text clip as
 * position keyframes. Tracking is one undoable step.
 */
import { hasKeyframesForPath } from "@/animation";
import { ApplyKeyframeSeriesCommand } from "@/commands/timeline/element/keyframes";
import type { EditorCore } from "@/core";
import {
	loadVideoElement,
	planSampleTimes,
	sampleFrames,
	sampleSize,
	videoFrameSource,
} from "@/media-index";
import { trackTemplate, toGrayFrame, type Box } from "@/tracking/match";
import type {
	SceneTracks,
	TextElement,
	TimelineTrack,
	VideoElement,
} from "@/timeline";
import {
	TICKS_PER_SECOND,
	ZERO_MEDIA_TIME,
	mediaTime,
	type MediaTime,
} from "@/wasm";
import { toast } from "sonner";

/** Analysis rate and working width, the same sampling stabilise uses. */
export const FOLLOW_SAMPLE_FPS = 15;
export const FOLLOW_SAMPLE_WIDTH = 320;
/** The tracked patch is a square this share of the sampled frame's width. */
const BOX_SHARE = 0.2;

const POSITION_X = "transform.positionX";
const POSITION_Y = "transform.positionY";

/** The properties following owns, and therefore clears before rewriting. */
const FOLLOWED_PATHS = [POSITION_X, POSITION_Y];

function readParam({
	element,
	key,
	fallback,
}: {
	element: TextElement | VideoElement;
	key: string;
	fallback: number;
}): number {
	const value = element.params[key];
	return typeof value === "number" ? value : fallback;
}

function roundTo3({ value }: { value: number }): number {
	return Math.round(value * 1000) / 1000;
}

/** The pixel mapping is only exact while the video keeps its stock transform. */
function hasDefaultTransform({ element }: { element: VideoElement }): boolean {
	return (
		readParam({ element, key: POSITION_X, fallback: 0 }) === 0 &&
		readParam({ element, key: POSITION_Y, fallback: 0 }) === 0 &&
		readParam({ element, key: "transform.scaleX", fallback: 1 }) === 1 &&
		readParam({ element, key: "transform.scaleY", fallback: 1 }) === 1 &&
		readParam({ element, key: "transform.rotate", fallback: 0 }) === 0
	);
}

/** Tracks below the given one, nearest first: the same order the renderer stacks them. */
function lowerTracks({
	tracks,
	trackId,
}: {
	tracks: SceneTracks;
	trackId: string;
}): TimelineTrack[] {
	const overlayIndex = tracks.overlay.findIndex(
		(track) => track.id === trackId,
	);
	// Overlay index 0 is the topmost track, so everything after it is below.
	const below = overlayIndex >= 0 ? tracks.overlay.slice(overlayIndex + 1) : [];
	return [...below, tracks.main];
}

function coversTime({
	element,
	time,
}: {
	element: TextElement | VideoElement;
	time: MediaTime;
}): boolean {
	return (
		element.startTime <= time && time < element.startTime + element.duration
	);
}

/** The topmost visible video element below the text that is playing at `time`. */
function findVideoUnderText({
	tracks,
	trackId,
	time,
}: {
	tracks: SceneTracks;
	trackId: string;
	time: MediaTime;
}): VideoElement | null {
	for (const track of lowerTracks({ tracks, trackId })) {
		if ("hidden" in track && track.hidden) continue;
		const element = track.elements.find(
			(candidate) =>
				candidate.type === "video" && coversTime({ element: candidate, time }),
		);
		if (element && element.type === "video") {
			return element;
		}
	}
	return null;
}

/**
 * Where a canvas point lands on the sampled copy of a video, plus how many
 * canvas pixels one sampled pixel covers. The video is contain-fitted to the
 * canvas, which is exact while its transform is untouched.
 */
function mapToSample({
	canvas,
	video,
	sample,
	canvasX,
	canvasY,
}: {
	canvas: { width: number; height: number };
	video: { width: number; height: number };
	sample: { width: number; height: number };
	canvasX: number;
	canvasY: number;
}): { x: number; y: number; scaleX: number; scaleY: number } {
	const containScale = Math.min(
		canvas.width / video.width,
		canvas.height / video.height,
	);
	const renderWidth = video.width * containScale;
	const renderHeight = video.height * containScale;
	const left = (canvas.width - renderWidth) / 2;
	const top = (canvas.height - renderHeight) / 2;
	return {
		x: ((canvasX - left) / renderWidth) * sample.width,
		y: ((canvasY - top) / renderHeight) * sample.height,
		scaleX: renderWidth / sample.width,
		scaleY: renderHeight / sample.height,
	};
}

function squareBox({
	centreX,
	centreY,
	frame,
}: {
	centreX: number;
	centreY: number;
	frame: { width: number; height: number };
}): Box {
	const side = Math.max(1, Math.round(frame.width * BOX_SHARE));
	const maxX = Math.max(0, frame.width - side);
	const maxY = Math.max(0, frame.height - side);
	return {
		x: Math.min(Math.max(0, Math.round(centreX - side / 2)), maxX),
		y: Math.min(Math.max(0, Math.round(centreY - side / 2)), maxY),
		w: side,
		h: side,
	};
}

/** Source times to sample for the text clip's span, at the analysis rate. */
function planSourceTimes({
	video,
	text,
	offsets,
	duration,
}: {
	video: VideoElement;
	text: TextElement;
	offsets: number[];
	duration: number;
}): number[] {
	const rate = video.retime?.rate ?? 1;
	const trimStart = video.trimStart / TICKS_PER_SECOND;
	const textOffset = (text.startTime - video.startTime) / TICKS_PER_SECOND;
	return offsets.map((offset) => {
		const seconds = trimStart + (textOffset + offset) * rate;
		// A seek at exactly the source end can fail, so stay a hair inside it.
		return Math.max(0, Math.min(duration - 0.001, seconds));
	});
}

/**
 * Tracks an object in the video below a text clip and writes the resulting
 * path onto the text as position keyframes, in one undoable step. Returns null
 * when the video has been moved or resized, where the mapping would no longer
 * hold.
 */
export async function followObject({
	editor,
	element,
	trackId,
	onProgress,
}: {
	editor: EditorCore;
	element: TextElement;
	trackId: string;
	onProgress?: (fraction: number) => void;
}): Promise<{ frames: number } | null> {
	const tracks = editor.scenes.getActiveScene().tracks;
	const video = findVideoUnderText({
		tracks,
		trackId,
		time: element.startTime,
	});
	if (!video) {
		throw new Error("Following needs a video clip below this text.");
	}
	if (!hasDefaultTransform({ element: video })) {
		toast.info(
			"Follow works on a video that has not been moved or resized, for now.",
		);
		return null;
	}

	const asset = editor.media
		.getAssets()
		.find((candidate) => candidate.id === video.mediaId);
	if (!asset?.file) {
		throw new Error("The media for this clip is not available.");
	}

	const canvas = editor.project.getActive().settings.canvasSize;
	const textDuration = element.duration / TICKS_PER_SECOND;
	const offsets = planSampleTimes({
		duration: textDuration,
		fps: FOLLOW_SAMPLE_FPS,
	});
	if (offsets.length < 2) {
		throw new Error("This text is too short to follow anything.");
	}

	const { video: videoElement, dispose } = await loadVideoElement({
		file: asset.file,
	});
	try {
		const size = sampleSize({
			videoWidth: videoElement.videoWidth,
			videoHeight: videoElement.videoHeight,
			width: FOLLOW_SAMPLE_WIDTH,
		});
		const times = planSourceTimes({
			video: video,
			text: element,
			offsets,
			duration: videoElement.duration,
		});
		const source = videoFrameSource({ video: videoElement, ...size });
		const { frames } = await sampleFrames({ source, times, onProgress });

		const mapped = mapToSample({
			canvas,
			video: {
				width: videoElement.videoWidth,
				height: videoElement.videoHeight,
			},
			sample: size,
			canvasX:
				canvas.width / 2 + readParam({ element, key: POSITION_X, fallback: 0 }),
			canvasY:
				canvas.height / 2 +
				readParam({ element, key: POSITION_Y, fallback: 0 }),
		});
		const box = squareBox({
			centreX: mapped.x,
			centreY: mapped.y,
			frame: size,
		});
		const gray = frames.map((rgba) =>
			toGrayFrame({ rgba, width: size.width, height: size.height }),
		);
		// The patch is read from the first frame only, so its pixels cannot drift.
		const displacements = trackTemplate({ frames: gray, box });

		const base = {
			x: readParam({ element, key: POSITION_X, fallback: 0 }),
			y: readParam({ element, key: POSITION_Y, fallback: 0 }),
		};
		const keyTime = ({ index }: { index: number }): MediaTime =>
			mediaTime({
				ticks: Math.round((offsets[index] ?? 0) * TICKS_PER_SECOND),
			});
		const series = [
			{
				propertyPath: POSITION_X,
				values: displacements.map((entry) => base.x + entry.dx * mapped.scaleX),
			},
			{
				propertyPath: POSITION_Y,
				values: displacements.map((entry) => base.y + entry.dy * mapped.scaleY),
			},
		].map((entry) => ({
			propertyPath: entry.propertyPath,
			keys: entry.values.map((value, index) => ({
				time: keyTime({ index }),
				value: roundTo3({ value }),
			})),
		}));

		editor.command.execute({
			command: new ApplyKeyframeSeriesCommand({
				trackId,
				elementId: element.id,
				series,
				clearPaths: FOLLOWED_PATHS,
				from: ZERO_MEDIA_TIME,
				to: element.duration,
			}),
		});

		return { frames: displacements.length };
	} finally {
		dispose();
	}
}

/**
 * Removes the position keyframes following wrote. Returns false when the text
 * was not following anything.
 */
export function stopFollowing({
	editor,
	element,
	trackId,
}: {
	editor: EditorCore;
	element: TextElement;
	trackId: string;
}): boolean {
	const hasKeys = FOLLOWED_PATHS.some((propertyPath) =>
		hasKeyframesForPath({
			animations: element.animations,
			propertyPath,
		}),
	);
	if (!hasKeys) {
		return false;
	}

	editor.command.execute({
		command: new ApplyKeyframeSeriesCommand({
			trackId,
			elementId: element.id,
			series: [],
			clearPaths: FOLLOWED_PATHS,
			from: ZERO_MEDIA_TIME,
			to: element.duration,
		}),
	});
	return true;
}
