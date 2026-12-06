import { EditorCore } from "@/core";
import { Command, type CommandResult } from "@/commands/base-command";
import { setChannel, upsertPathKeyframe } from "@/animation";
import { updateElementInSceneTracks } from "@/timeline";
import type { SceneTracks } from "@/timeline";
import { resolveAnimationTarget } from "@/timeline/animation-targets";
import { VOLUME_DB_MAX, VOLUME_DB_MIN } from "@/timeline/audio-constants";
import { clamp } from "@/utils/math";
import { type MediaTime, mediaTime, TICKS_PER_SECOND } from "@/wasm";

interface DuckingPoint {
	time: number;
	gainDb: number;
}

function roundTo2({ value }: { value: number }): number {
	return Math.round(value * 100) / 100;
}

/**
 * Writes a ducking plan (seconds on the clip's own timeline, dB relative to
 * its base volume) onto the clip's volume keyframes as one undoable step.
 */
export class ApplyDuckingCommand extends Command {
	private savedState: SceneTracks | null = null;
	private readonly trackId: string;
	private readonly elementId: string;
	private readonly points: DuckingPoint[];

	constructor({
		trackId,
		elementId,
		points,
	}: {
		trackId: string;
		elementId: string;
		points: DuckingPoint[];
	}) {
		super();
		this.trackId = trackId;
		this.elementId = elementId;
		this.points = points;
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
				if (!target) {
					return element;
				}

				const baseDb =
					typeof element.params.volume === "number" ? element.params.volume : 0;
				const sortedPoints = [...this.points].sort(
					(left, right) => left.time - right.time,
				);
				let animations = setChannel({
					animations: element.animations,
					propertyPath: "volume",
					channel: undefined,
				});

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
