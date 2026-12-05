import { EditorCore } from "@/core";
import { Command, type CommandResult } from "@/commands/base-command";
import {
	getElementKeyframes,
	removeElementKeyframe,
	upsertPathKeyframe,
} from "@/animation";
import {
	clampFadeSeconds,
	fadeGainPoints,
	type FadeShape,
} from "@/audio-analysis/fades";
import { updateElementInSceneTracks } from "@/timeline";
import type { SceneTracks } from "@/timeline";
import { resolveAnimationTarget } from "@/timeline/animation-targets";
import { VOLUME_DB_MAX, VOLUME_DB_MIN } from "@/timeline/audio-constants";
import { clamp } from "@/utils/math";
import { type MediaTime, mediaTime, TICKS_PER_SECOND } from "@/wasm";

function roundTo2({ value }: { value: number }): number {
	return Math.round(value * 100) / 100;
}

/**
 * Writes a fade-in and a fade-out (seconds on the clip's own timeline) onto the
 * clip's volume keyframes as one undoable step. Keyframes in the flat middle
 * are left alone so ducking survives a fade.
 */
export class ApplyAudioFadeCommand extends Command {
	private savedState: SceneTracks | null = null;
	private readonly trackId: string;
	private readonly elementId: string;
	private readonly inSeconds: number;
	private readonly outSeconds: number;
	private readonly shape: FadeShape;

	constructor({
		trackId,
		elementId,
		inSeconds,
		outSeconds,
		shape,
	}: {
		trackId: string;
		elementId: string;
		inSeconds: number;
		outSeconds: number;
		shape: FadeShape;
	}) {
		super();
		this.trackId = trackId;
		this.elementId = elementId;
		this.inSeconds = inSeconds;
		this.outSeconds = outSeconds;
		this.shape = shape;
	}

	execute(): CommandResult | undefined {
		const editor = EditorCore.getInstance();
		this.savedState = editor.scenes.getActiveScene().tracks;

		const updatedTracks = updateElementInSceneTracks({
			tracks: this.savedState,
			trackId: this.trackId,
			elementId: this.elementId,
			update: (element) => {
				const target = resolveAnimationTarget({
					element,
					path: "volume",
				});
				if (!target || element.duration <= 0) {
					return element;
				}

				const baseDb =
					typeof element.params.volume === "number" ? element.params.volume : 0;
				const durationSeconds = element.duration / TICKS_PER_SECOND;
				const fade = clampFadeSeconds({
					inSeconds: this.inSeconds,
					outSeconds: this.outSeconds,
					durationSeconds,
				});
				const points = fadeGainPoints({
					shape: this.shape,
					inSeconds: this.inSeconds,
					outSeconds: this.outSeconds,
					durationSeconds,
				});
				const fadeInEnd = Math.round(fade.inSeconds * TICKS_PER_SECOND);
				const fadeOutStart = Math.round(
					(durationSeconds - fade.outSeconds) * TICKS_PER_SECOND,
				);

				let animations = element.animations;
				const fadeKeyframes = getElementKeyframes({ animations }).filter(
					(keyframe) => {
						if (keyframe.propertyPath !== "volume") {
							return false;
						}
						const time = Number(keyframe.time);
						const inFadeIn = fade.inSeconds > 0 && time <= fadeInEnd;
						const inFadeOut =
							fade.outSeconds > 0 && time >= fadeOutStart;
						return inFadeIn || inFadeOut;
					},
				);
				for (const keyframe of fadeKeyframes) {
					animations = removeElementKeyframe({
						animations,
						propertyPath: "volume",
						keyframeId: keyframe.id,
					});
				}

				const sortedPoints = [...points].sort(
					(left, right) => left.time - right.time,
				);
				for (const point of sortedPoints) {
					const time: MediaTime = mediaTime({
						ticks: clamp({
							value: Math.round(point.time * TICKS_PER_SECOND),
							min: 0,
							max: element.duration,
						}),
					});
					const value = clamp({
						value: roundTo2({ value: baseDb + point.gainDb }),
						min: VOLUME_DB_MIN,
						max: VOLUME_DB_MAX,
					});
					animations = upsertPathKeyframe({
						animations,
						propertyPath: "volume",
						time,
						value,
						interpolation: "linear",
						channelLayout: target.channelLayout,
						coerceValue: target.coerceValue,
					});
				}

				return { ...element, animations };
			},
		});

		editor.timeline.updateTracks(updatedTracks);
		return undefined;
	}

	undo(): void {
		if (!this.savedState) {
			return;
		}

		const editor = EditorCore.getInstance();
		editor.timeline.updateTracks(this.savedState);
	}
}
