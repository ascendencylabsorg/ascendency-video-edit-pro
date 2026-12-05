import { EditorCore } from "@/core";
import { Command, type CommandResult } from "@/commands/base-command";
import { getChannel, setChannel, upsertPathKeyframe } from "@/animation";
import { removeKeyframe } from "@/animation/keyframes";
import type {
	AnimationChannel,
	AnimationPath,
	ElementAnimations,
} from "@/animation/types";
import { updateElementInSceneTracks } from "@/timeline";
import type { SceneTracks } from "@/timeline";
import { resolveAnimationTarget } from "@/timeline/animation-targets";
import {
	type MediaTime,
	maxMediaTime,
	minMediaTime,
	ZERO_MEDIA_TIME,
} from "@/wasm";

export interface KeyframeSeriesPoint {
	time: MediaTime;
	value: number;
}

export interface KeyframeSeries {
	propertyPath: AnimationPath;
	keys: KeyframeSeriesPoint[];
}

/** Keeps a key inside the clip, the same way a single upsert does. */
function clampKeyTime({
	time,
	duration,
}: {
	time: MediaTime;
	duration: MediaTime;
}): MediaTime {
	return maxMediaTime({
		a: ZERO_MEDIA_TIME,
		b: minMediaTime({ a: time, b: duration }),
	});
}

/** Drops the keys of one path that sit inside `[from, to]`. */
function clearKeysInRange({
	animations,
	propertyPath,
	from,
	to,
}: {
	animations: ElementAnimations | undefined;
	propertyPath: AnimationPath;
	from: MediaTime;
	to: MediaTime;
}): ElementAnimations | undefined {
	const channel = getChannel({ animations, propertyPath });
	if (!channel) {
		return animations;
	}

	let nextChannel: AnimationChannel | undefined = channel;
	for (const keyframe of channel.keys) {
		if (keyframe.time < from || keyframe.time > to) continue;
		nextChannel = removeKeyframe({
			channel: nextChannel,
			keyframeId: keyframe.id,
		});
	}

	return setChannel({ animations, propertyPath, channel: nextChannel });
}

/**
 * Writes whole series of keyframes in one undoable step, after deleting any
 * keys that already sat in the same time range. A stabiliser run produces
 * hundreds of keys per property, so doing this one command per key would fill
 * the undo history with noise.
 */
export class ApplyKeyframeSeriesCommand extends Command {
	private savedState: SceneTracks | null = null;
	private readonly trackId: string;
	private readonly elementId: string;
	private readonly series: KeyframeSeries[];
	private readonly clearPaths: AnimationPath[];
	private readonly from: MediaTime;
	private readonly to: MediaTime;

	constructor({
		trackId,
		elementId,
		series,
		clearPaths,
		from,
		to,
	}: {
		trackId: string;
		elementId: string;
		series: KeyframeSeries[];
		clearPaths?: AnimationPath[];
		from: MediaTime;
		to: MediaTime;
	}) {
		super();
		this.trackId = trackId;
		this.elementId = elementId;
		this.series = series;
		this.clearPaths = clearPaths ?? series.map((entry) => entry.propertyPath);
		this.from = from;
		this.to = to;
	}

	execute(): CommandResult | undefined {
		const editor = EditorCore.getInstance();
		this.savedState = editor.scenes.getActiveScene().tracks;

		const updatedTracks = updateElementInSceneTracks({
			tracks: this.savedState,
			trackId: this.trackId,
			elementId: this.elementId,
			update: (element) => {
				let animations = element.animations;
				for (const propertyPath of this.clearPaths) {
					animations = clearKeysInRange({
						animations,
						propertyPath,
						from: this.from,
						to: this.to,
					});
				}

				for (const entry of this.series) {
					const target = resolveAnimationTarget({
						element,
						path: entry.propertyPath,
					});
					if (!target) continue;

					for (const key of entry.keys) {
						animations = upsertPathKeyframe({
							animations,
							propertyPath: entry.propertyPath,
							time: clampKeyTime({
								time: key.time,
								duration: element.duration,
							}),
							value: key.value,
							interpolation: "linear",
							channelLayout: target.channelLayout,
							coerceValue: target.coerceValue,
						});
					}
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
