import { EditorCore } from "@/core";
import { Command, type CommandResult } from "@/commands/base-command";
import {
	getChannel,
	getCurveHandlesForNormalizedCubicBezier,
	getEditableScalarChannels,
	setChannel,
	updateScalarKeyframeCurve,
	upsertPathKeyframe,
} from "@/animation";
import { removeKeyframe } from "@/animation/keyframes";
import type {
	AnimationChannel,
	ElementAnimations,
	ScalarAnimationKey,
} from "@/animation/types";
import type { MotionKey, MotionPhase, MotionPlan } from "@/motion";
import type { ParamChannelLayout } from "@/params";
import { updateElementInSceneTracks } from "@/timeline";
import type { SceneTracks, TimelineElement } from "@/timeline";
import { resolveAnimationTarget } from "@/timeline/animation-targets";
import { clamp } from "@/utils/math";
import { type MediaTime, mediaTime } from "@/wasm";

/** Leaf params expose a single component named "value"; composite ones start there too. */
function getPrimaryComponentKey({
	channelLayout,
}: {
	channelLayout: ParamChannelLayout;
}): string {
	return channelLayout.kind === "leaf"
		? channelLayout.component.key
		: (channelLayout.components[0]?.key ?? "value");
}

/** Plan times are clip-relative ticks; keep them inside the clip. */
function getKeyTime({
	element,
	key,
}: {
	element: TimelineElement;
	key: MotionKey;
}): MediaTime {
	return mediaTime({
		ticks: clamp({
			value: Math.round(key.time),
			min: 0,
			max: element.duration,
		}),
	});
}

/**
 * Drops only the keys of this path that sit inside the plan's own time span,
 * so an In preset does not wipe an Out preset (and vice versa), then writes the
 * planned keys and their bezier handles.
 */
function applyPlan({
	element,
	animations,
	plan,
}: {
	element: TimelineElement;
	animations: ElementAnimations | undefined;
	plan: MotionPlan;
}): ElementAnimations | undefined {
	const target = resolveAnimationTarget({ element, path: plan.path });
	if (!target) {
		return animations;
	}

	const keys = [...plan.keys].sort((left, right) => left.time - right.time);
	const firstKey = keys[0];
	const lastKey = keys[keys.length - 1];
	if (!firstKey || !lastKey) {
		return animations;
	}

	const spanStart = getKeyTime({ element, key: firstKey });
	const spanEnd = getKeyTime({ element, key: lastKey });
	const componentKey = getPrimaryComponentKey({
		channelLayout: target.channelLayout,
	});

	const existingChannel = getChannel({
		animations,
		propertyPath: plan.path,
	});
	if (existingChannel) {
		const keyframesInSpan = existingChannel.keys.filter(
			(keyframe) => keyframe.time >= spanStart && keyframe.time <= spanEnd,
		);
		let channel: AnimationChannel | undefined = existingChannel;
		for (const keyframe of keyframesInSpan) {
			channel = removeKeyframe({ channel, keyframeId: keyframe.id });
		}
		animations = setChannel({
			animations,
			propertyPath: plan.path,
			channel,
		});
	}

	for (const key of keys) {
		animations = upsertPathKeyframe({
			animations,
			propertyPath: plan.path,
			time: getKeyTime({ element, key }),
			value: key.value,
			interpolation: key.easing === "linear" ? "linear" : "bezier",
			channelLayout: target.channelLayout,
			coerceValue: target.coerceValue,
		});
	}

	return applyPlanCurves({ animations, plan, componentKey, keys, element });
}

/** Turns each bezier segment of the plan into handles on the two keys it joins. */
function applyPlanCurves({
	animations,
	plan,
	componentKey,
	keys,
	element,
}: {
	animations: ElementAnimations | undefined;
	plan: MotionPlan;
	componentKey: string;
	keys: MotionKey[];
	element: TimelineElement;
}): ElementAnimations | undefined {
	const channel = getEditableScalarChannels({
		animations,
		propertyPath: plan.path,
	})?.channels.find(
		(candidate) => candidate.componentKey === componentKey,
	)?.channel;
	if (!channel) {
		return animations;
	}

	const keyAtTime = new Map<number, ScalarAnimationKey>(
		channel.keys.map((key) => [key.time, key]),
	);
	let nextAnimations = animations;
	for (let index = 0; index < keys.length - 1; index++) {
		const key = keys[index];
		const nextKey = keys[index + 1];
		if (!key || !nextKey || key.easing === "linear") {
			continue;
		}

		const leftKey = keyAtTime.get(getKeyTime({ element, key }));
		const rightKey = keyAtTime.get(getKeyTime({ element, key: nextKey }));
		if (!leftKey || !rightKey || leftKey.id === rightKey.id) {
			continue;
		}

		const handles = getCurveHandlesForNormalizedCubicBezier({
			leftKey,
			rightKey,
			cubicBezier: key.easing,
		});
		if (!handles) {
			continue;
		}

		nextAnimations = updateScalarKeyframeCurve({
			animations: nextAnimations,
			propertyPath: plan.path,
			componentKey,
			keyframeId: leftKey.id,
			patch: { rightHandle: handles.rightHandle },
		});
		nextAnimations = updateScalarKeyframeCurve({
			animations: nextAnimations,
			propertyPath: plan.path,
			componentKey,
			keyframeId: rightKey.id,
			patch: { leftHandle: handles.leftHandle },
		});
	}

	return nextAnimations;
}

/**
 * Writes an in/out motion plan (from planMotion) onto the clip's keyframes as
 * one undoable step. Only the paths the plan mentions are touched, and only
 * inside each plan's own time span.
 */
export class ApplyMotionCommand extends Command {
	/** Which end of the clip this plan animates; recorded for the caller. */
	readonly phase: MotionPhase;
	private savedState: SceneTracks | null = null;
	private readonly trackId: string;
	private readonly elementId: string;
	private readonly plans: MotionPlan[];

	constructor({
		trackId,
		elementId,
		plans,
		phase,
	}: {
		trackId: string;
		elementId: string;
		plans: MotionPlan[];
		phase: MotionPhase;
	}) {
		super();
		this.trackId = trackId;
		this.elementId = elementId;
		this.plans = plans;
		this.phase = phase;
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
				for (const plan of this.plans) {
					animations = applyPlan({ element, animations, plan });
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
