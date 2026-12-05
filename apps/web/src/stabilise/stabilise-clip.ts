/**
 * Stabilises a video clip the way vid.stab does — as used by Kdenlive and
 * Shotcut (https://github.com/georgmartius/vid.stab): find the camera's real
 * path, smooth it, and write the difference back as keyframes plus a small
 * zoom so the shifted frame never shows its edges.
 *
 * The analysis samples the clip's own source range at 15 fps and 320 px wide;
 * detected motion is scaled back up to source pixels before it becomes a
 * position keyframe, so the same analysis works whatever the clip's size.
 */
import { hasKeyframesForPath } from "@/animation";
import { BatchCommand } from "@/commands/batch-command";
import { ApplyKeyframeSeriesCommand } from "@/commands/timeline/element/keyframes";
import { UpdateElementsCommand } from "@/commands/timeline/element";
import type { Command } from "@/commands/base-command";
import type { EditorCore } from "@/core";
import {
	loadVideoElement,
	planSampleTimes,
	sampleFrames,
	sampleSize,
	videoFrameSource,
} from "@/media-index";
import {
	LEVELS,
	accumulatePath,
	corrections,
	estimateMotion,
	smoothPath,
	toGray,
	zoomToCover,
	type Motion,
	type StabiliseLevel,
} from "@/stabilise/motion";
import {
	findTrackInSceneTracks,
	type TimelineElement,
	type VideoElement,
} from "@/timeline";
import {
	TICKS_PER_SECOND,
	ZERO_MEDIA_TIME,
	mediaTime,
	type MediaTime,
} from "@/wasm";

/** Analysis rate and working width: enough detail to see a shaky hand, cheap enough to run. */
export const STABILISE_SAMPLE_FPS = 15;
export const STABILISE_SAMPLE_WIDTH = 320;

const POSITION_X = "transform.positionX";
const POSITION_Y = "transform.positionY";
const ROTATE = "transform.rotate";
const SCALE_X = "transform.scaleX";
const SCALE_Y = "transform.scaleY";

/** The properties stabilisation owns, and therefore clears before rewriting. */
const STABILISED_PATHS = [POSITION_X, POSITION_Y, ROTATE];

/**
 * The scale each clip had before it was stabilised, so Remove can put it back.
 * Nothing is stored in the project schema — a reload just leaves the zoom on.
 */
const scaleBeforeStabilise = new Map<
	string,
	{ scaleX: number; scaleY: number }
>();

function readParam({
	element,
	key,
	fallback,
}: {
	element: TimelineElement;
	key: string;
	fallback: number;
}): number {
	const value = element.params[key];
	return typeof value === "number" ? value : fallback;
}

function roundTo3({ value }: { value: number }): number {
	return Math.round(value * 1000) / 1000;
}

function findVideoElement({
	editor,
	trackId,
	elementId,
}: {
	editor: EditorCore;
	trackId: string;
	elementId: string;
}): VideoElement {
	const track = findTrackInSceneTracks({
		tracks: editor.scenes.getActiveScene().tracks,
		trackId,
	});
	const element = track?.elements.find(
		(candidate) => candidate.id === elementId,
	);
	if (!element || element.type !== "video") {
		throw new Error("Stabilise needs a video clip.");
	}
	return element;
}

/** Source seconds to sample: the clip's visible range, at the analysis rate. */
function planSourceTimes({
	element,
	offsets,
	duration,
}: {
	element: VideoElement;
	offsets: number[];
	duration: number;
}): number[] {
	const rate = element.retime?.rate ?? 1;
	const trimStart = element.trimStart / TICKS_PER_SECOND;
	return offsets.map((offset) => {
		const seconds = trimStart + offset * rate;
		// A seek at exactly the source end can fail, so stay a hair inside it.
		return Math.max(0, Math.min(duration - 0.001, seconds));
	});
}

/**
 * Analyses and stabilises a clip in one undoable step. Motion keyframes go in
 * at every sampled frame, on top of the clip's own position and rotation.
 */
export async function stabiliseClip({
	editor,
	trackId,
	elementId,
	level,
	signal,
	onProgress,
}: {
	editor: EditorCore;
	trackId: string;
	elementId: string;
	level: StabiliseLevel;
	signal?: AbortSignal;
	onProgress?: (fraction: number) => void;
}): Promise<{ frames: number; zoom: number }> {
	const element = findVideoElement({ editor, trackId, elementId });
	const asset = editor.media
		.getAssets()
		.find((candidate) => candidate.id === element.mediaId);
	if (!asset?.file) {
		throw new Error("The media for this clip is not available.");
	}

	const { video, dispose } = await loadVideoElement({ file: asset.file });
	try {
		const size = sampleSize({
			videoWidth: video.videoWidth,
			videoHeight: video.videoHeight,
			width: STABILISE_SAMPLE_WIDTH,
		});
		const offsets = planSampleTimes({
			duration: element.duration / TICKS_PER_SECOND,
			fps: STABILISE_SAMPLE_FPS,
		});
		if (offsets.length < 2) {
			throw new Error("This clip is too short to stabilise.");
		}
		const times = planSourceTimes({
			element,
			offsets,
			duration: video.duration,
		});
		const source = videoFrameSource({ video, ...size });
		const { frames } = await sampleFrames({
			source,
			times,
			signal,
			onProgress,
		});

		const gray = frames.map((rgba) =>
			toGray({ rgba, width: size.width, height: size.height }),
		);
		const motions: Motion[] = [];
		for (let index = 1; index < gray.length; index += 1) {
			const prev = gray[index - 1];
			const next = gray[index];
			if (!prev || !next) continue;
			motions.push(
				estimateMotion({
					prev,
					next,
					width: size.width,
					height: size.height,
				}),
			);
		}
		const path = accumulatePath({ motions });
		const smoothed = smoothPath({ path, radius: LEVELS[level] });
		const frameCorrections = corrections({ path, smoothed });
		const zoom = zoomToCover({
			corrections: frameCorrections,
			width: size.width,
			height: size.height,
		});

		// Motion is measured on the 320 px copy; positions are canvas pixels.
		const sampleToClip = video.videoWidth / size.width;
		const base = {
			x: readParam({ element, key: POSITION_X, fallback: 0 }),
			y: readParam({ element, key: POSITION_Y, fallback: 0 }),
			rotate: readParam({ element, key: ROTATE, fallback: 0 }),
		};
		const keyTime = ({ index }: { index: number }): MediaTime =>
			mediaTime({
				ticks: Math.round((offsets[index] ?? 0) * TICKS_PER_SECOND),
			});

		const positionXKeys = {
			propertyPath: POSITION_X,
			values: frameCorrections.dx.map((value) => base.x + value * sampleToClip),
		};
		const positionYKeys = {
			propertyPath: POSITION_Y,
			values: frameCorrections.dy.map((value) => base.y + value * sampleToClip),
		};
		const rotationKeys = {
			propertyPath: ROTATE,
			values: frameCorrections.angle.map(
				(value) => base.rotate + (value * 180) / Math.PI,
			),
		};
		const series = [positionXKeys, positionYKeys, rotationKeys].map(
			(entry) => ({
				propertyPath: entry.propertyPath,
				keys: entry.values.map((value, index) => ({
					time: keyTime({ index }),
					value: roundTo3({ value }),
				})),
			}),
		);

		// A re-run must not compound the zoom, so scale from the remembered
		// pre-stabilise value when there is one.
		const currentScale = {
			scaleX: readParam({ element, key: SCALE_X, fallback: 1 }),
			scaleY: readParam({ element, key: SCALE_Y, fallback: 1 }),
		};
		const baseScale = scaleBeforeStabilise.get(elementId) ?? currentScale;
		const commands: Command[] = [
			new ApplyKeyframeSeriesCommand({
				trackId,
				elementId,
				series,
				clearPaths: STABILISED_PATHS,
				from: ZERO_MEDIA_TIME,
				to: element.duration,
			}),
			new UpdateElementsCommand({
				updates: [
					{
						trackId,
						elementId,
						patch: {
							params: {
								...element.params,
								[SCALE_X]: baseScale.scaleX * zoom,
								[SCALE_Y]: baseScale.scaleY * zoom,
							},
						},
					},
				],
			}),
		];
		editor.command.execute({ command: new BatchCommand(commands) });
		scaleBeforeStabilise.set(elementId, baseScale);

		return { frames: gray.length, zoom };
	} finally {
		dispose();
	}
}

/**
 * Removes what stabiliseClip wrote: its position and rotation keys, and the
 * zoom (back to the scale the clip had before, when this session knows it).
 */
export function removeStabilisation({
	editor,
	trackId,
	elementId,
}: {
	editor: EditorCore;
	trackId: string;
	elementId: string;
}): boolean {
	const element = findVideoElement({ editor, trackId, elementId });
	const rememberedScale = scaleBeforeStabilise.get(elementId);
	const hasKeys = STABILISED_PATHS.some((propertyPath) =>
		hasKeyframesForPath({
			animations: element.animations,
			propertyPath,
		}),
	);
	if (!hasKeys && !rememberedScale) {
		return false;
	}

	const commands: Command[] = [
		new ApplyKeyframeSeriesCommand({
			trackId,
			elementId,
			series: [],
			clearPaths: STABILISED_PATHS,
			from: ZERO_MEDIA_TIME,
			to: element.duration,
		}),
	];
	if (rememberedScale) {
		commands.push(
			new UpdateElementsCommand({
				updates: [
					{
						trackId,
						elementId,
						patch: {
							params: {
								...element.params,
								[SCALE_X]: rememberedScale.scaleX,
								[SCALE_Y]: rememberedScale.scaleY,
							},
						},
					},
				],
			}),
		);
	}

	editor.command.execute({ command: new BatchCommand(commands) });
	scaleBeforeStabilise.delete(elementId);
	return true;
}
