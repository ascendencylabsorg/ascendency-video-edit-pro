import { EditorCore } from "@/core";
import { Command, type CommandResult } from "@/commands/base-command";
import { buildMaskParamPath, upsertPathKeyframe } from "@/animation";
import { getMaskDefinition, registerDefaultMasks } from "@/masks";
import { coerceParamValue, getParamChannelLayout } from "@/params";
import type { ParamDefinition } from "@/params";
import { updateElementInSceneTracks } from "@/timeline";
import { isMaskableElement } from "@/timeline/element-utils";
import type { AnimationInterpolation } from "@/animation/types";
import type { SceneTracks, TimelineElement } from "@/timeline";
import {
	type MediaTime,
	maxMediaTime,
	minMediaTime,
	ZERO_MEDIA_TIME,
} from "@/wasm";

function getMaskParam({
	element,
	maskId,
	paramKey,
}: {
	element: TimelineElement;
	maskId: string;
	paramKey: string;
}): ParamDefinition | null {
	if (!isMaskableElement(element)) {
		return null;
	}

	const mask = element.masks?.find((candidate) => candidate.id === maskId);
	if (!mask) {
		return null;
	}

	registerDefaultMasks();
	const definition = getMaskDefinition(mask.type);
	const param = definition.params.find(
		(candidate) => candidate.key === paramKey,
	);
	if (!param || param.keyframable === false) {
		return null;
	}

	return param;
}

export class UpsertMaskParamKeyframeCommand extends Command {
	private savedState: SceneTracks | null = null;
	private readonly trackId: string;
	private readonly elementId: string;
	private readonly maskId: string;
	private readonly paramKey: string;
	private readonly time: MediaTime;
	private readonly value: number | string | boolean;
	private readonly interpolation: AnimationInterpolation | undefined;
	private readonly keyframeId: string | undefined;

	constructor({
		trackId,
		elementId,
		maskId,
		paramKey,
		time,
		value,
		interpolation,
		keyframeId,
	}: {
		trackId: string;
		elementId: string;
		maskId: string;
		paramKey: string;
		time: MediaTime;
		value: number | string | boolean;
		interpolation?: AnimationInterpolation;
		keyframeId?: string;
	}) {
		super();
		this.trackId = trackId;
		this.elementId = elementId;
		this.maskId = maskId;
		this.paramKey = paramKey;
		this.time = time;
		this.value = value;
		this.interpolation = interpolation;
		this.keyframeId = keyframeId;
	}

	execute(): CommandResult | undefined {
		const editor = EditorCore.getInstance();
		this.savedState = editor.scenes.getActiveScene().tracks;

		const updatedTracks = updateElementInSceneTracks({
			tracks: this.savedState,
			trackId: this.trackId,
			elementId: this.elementId,
			elementPredicate: isMaskableElement,
			update: (element) => {
				const boundedTime = maxMediaTime({
					a: ZERO_MEDIA_TIME,
					b: minMediaTime({ a: this.time, b: element.duration }),
				});
				const param = getMaskParam({
					element,
					maskId: this.maskId,
					paramKey: this.paramKey,
				});
				if (!param) {
					return element;
				}

				const animations = upsertPathKeyframe({
					animations: element.animations,
					propertyPath: buildMaskParamPath({
						maskId: this.maskId,
						paramKey: this.paramKey,
					}),
					time: boundedTime,
					value: this.value,
					interpolation: this.interpolation,
					keyframeId: this.keyframeId,
					channelLayout: getParamChannelLayout({ param }),
					coerceValue: ({ value }) => coerceParamValue({ param, value }),
				});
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
