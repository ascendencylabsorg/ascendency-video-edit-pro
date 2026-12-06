/**
 * Removes flicker from a clip the way MLT's deflicker filter does for Kdenlive
 * and Shotcut: measure each sampled frame's mean brightness, smooth that series
 * over a window of neighbouring frames, and correct each frame by the
 * difference (see ./flicker.ts).
 *
 * Nothing new is stored in the project schema: the corrections ride on a
 * Colour adjust effect as Brightness keyframes, which is what the renderer
 * already knows how to draw.
 */
import { buildEffectParamPath, hasKeyframesForPath } from "@/animation";
import { BatchCommand } from "@/commands/batch-command";
import type { Command } from "@/commands/base-command";
import {
	RemoveClipEffectCommand,
	UpdateElementsCommand,
	UpsertEffectParamKeyframeCommand,
} from "@/commands/timeline";
import type { EditorCore } from "@/core";
import {
	brightnessCorrections,
	brightnessSlider,
	hasFlicker,
	meanLuma,
} from "@/deflicker/flicker";
import { buildDefaultEffectInstance, registerDefaultEffects } from "@/effects";
import {
	COLOUR_ADJUST_KEYS,
	colourAdjustEffectDefinition,
} from "@/effects/definitions/colour-adjust";
import type { Effect } from "@/effects/types";
import {
	loadVideoElement,
	planSampleTimes,
	sampleFrames,
	sampleSize,
	videoFrameSource,
} from "@/media-index";
import type { VideoElement } from "@/timeline";
import { TICKS_PER_SECOND, mediaTime, type MediaTime } from "@/wasm";

/** Analysis rate and working width: enough to see a brightness step, cheap to run. */
export const DEFLICKER_SAMPLE_FPS = 10;
export const DEFLICKER_SAMPLE_WIDTH = 160;

const COLOUR_ADJUST_TYPE = colourAdjustEffectDefinition.type;
const BRIGHTNESS_KEY = "brightness";

export interface DeflickerResult {
	applied: boolean;
	/** How many per-frame corrections were written; only set when applied. */
	corrections?: number;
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
 * True when every slider but Brightness is neutral and neither that slider nor
 * any other is keyframed, i.e. this is the effect deflickerClip writes. The
 * effect instance has no free-text label, so this shape is how the fix is
 * recognised without changing the schema.
 */
function isDeflickerEffect({
	element,
	effect,
}: {
	element: VideoElement;
	effect: Effect;
}): boolean {
	const hasBrightnessKeys = hasKeyframesForPath({
		animations: element.animations,
		propertyPath: buildEffectParamPath({
			effectId: effect.id,
			paramKey: BRIGHTNESS_KEY,
		}),
	});
	if (!hasBrightnessKeys) return false;

	return COLOUR_ADJUST_KEYS.every((key) => {
		if (key === BRIGHTNESS_KEY) return true;
		const value = effect.params[key];
		const keyframed = hasKeyframesForPath({
			animations: element.animations,
			propertyPath: buildEffectParamPath({
				effectId: effect.id,
				paramKey: key,
			}),
		});
		return (typeof value !== "number" || value === 0) && !keyframed;
	});
}

/** The last Colour adjust effect on the clip that only carries a flicker fix. */
export function findDeflickerEffect({
	element,
}: {
	element: VideoElement;
}): Effect | null {
	const effects = element.effects ?? [];
	for (let index = effects.length - 1; index >= 0; index -= 1) {
		const effect = effects[index];
		if (!effect || effect.type !== COLOUR_ADJUST_TYPE) continue;
		if (isDeflickerEffect({ element, effect })) return effect;
	}
	return null;
}

/** Whether the clip currently carries a flicker fix from this filter. */
export function hasDeflickerFix({
	element,
}: {
	element: VideoElement;
}): boolean {
	return findDeflickerEffect({ element }) !== null;
}

/**
 * Measures the clip and, when it flickers, writes the corrections as Brightness
 * keyframes on one new Colour adjust effect, all in a single undoable step.
 */
export async function deflickerClip({
	editor,
	element,
	trackId,
	onProgress,
}: {
	editor: EditorCore;
	element: VideoElement;
	trackId: string;
	onProgress?: (fraction: number) => void;
}): Promise<DeflickerResult> {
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
			width: DEFLICKER_SAMPLE_WIDTH,
		});
		const offsets = planSampleTimes({
			duration: element.duration / TICKS_PER_SECOND,
			fps: DEFLICKER_SAMPLE_FPS,
		});
		const times = planSourceTimes({
			element,
			offsets,
			duration: video.duration,
		});
		const { frames } = await sampleFrames({
			source: videoFrameSource({ video, ...size }),
			times,
			onProgress,
		});
		const values = frames.map((rgba) =>
			meanLuma({ data: rgba, width: size.width, height: size.height }),
		);

		if (!hasFlicker({ values })) {
			return { applied: false };
		}

		const corrections = brightnessCorrections({ values });
		registerDefaultEffects();
		const effect = buildDefaultEffectInstance({
			effectType: COLOUR_ADJUST_TYPE,
		});
		const keyTime = ({ index }: { index: number }): MediaTime =>
			mediaTime({
				ticks: Math.round((offsets[index] ?? 0) * TICKS_PER_SECOND),
			});
		const commands: Command[] = [
			new UpdateElementsCommand({
				updates: [
					{
						trackId,
						elementId: element.id,
						patch: { effects: [...(element.effects ?? []), effect] },
					},
				],
			}),
			...corrections.map(
				(correction, index) =>
					new UpsertEffectParamKeyframeCommand({
						trackId,
						elementId: element.id,
						effectId: effect.id,
						paramKey: BRIGHTNESS_KEY,
						time: keyTime({ index }),
						value: brightnessSlider({ offset: correction }),
						interpolation: "linear",
					}),
			),
		];

		editor.command.execute({ command: new BatchCommand(commands) });
		return { applied: true, corrections: corrections.length };
	} finally {
		dispose();
	}
}

/** Removes the Colour adjust effect deflickerClip added, if the clip has one. */
export function removeDeflicker({
	editor,
	element,
	trackId,
}: {
	editor: EditorCore;
	element: VideoElement;
	trackId: string;
}): boolean {
	const effect = findDeflickerEffect({ element });
	if (!effect) {
		return false;
	}

	editor.command.execute({
		command: new RemoveClipEffectCommand({
			trackId,
			elementId: element.id,
			effectId: effect.id,
		}),
	});
	return true;
}
