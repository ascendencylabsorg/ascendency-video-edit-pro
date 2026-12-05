"use client";

import { useRef } from "react";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { Clock01Icon } from "@hugeicons/core-free-icons";
import { useEditor } from "@/editor/use-editor";
import { Button } from "@/components/ui/button";
import { NumberField } from "@/components/ui/number-field";
import {
	Section,
	SectionContent,
	SectionField,
	SectionFields,
	SectionHeader,
	SectionTitle,
} from "@/components/section";
import { usePropertyDraft } from "@/components/editor/panels/properties/hooks/use-property-draft";
import {
	ApplyTransitionToAllCommand,
	RemoveAllTransitionsCommand,
	RemoveTransitionCommand,
	SetAllTransitionDurationsCommand,
	UpdateTransitionCommand,
} from "@/commands/timeline/element/transitions";
import {
	appliedToAllLabel,
	transitionCount,
	transitionCountLabel,
} from "@/transitions/count";
import {
	durationLimits,
	nextClipOf,
	parseSecondsInput,
	secondsToDisplay,
} from "@/transitions/duration-field";
import { loadTransitionPresets } from "@/transitions/load-presets";
import { TICKS_PER_SEC, clampTyped } from "@/transitions/rules";
import { TRANSITION_MESSAGES } from "@/transitions/types";
import type { Transition } from "@/transitions/types";
import type { ImageElement, VideoElement } from "@/timeline";

const DEFAULT_TRANSITION_DURATION = 60_000;

export function TransitionTab({
	element,
}: {
	element: VideoElement | ImageElement;
	trackId: string;
}) {
	const editor = useEditor();
	const transition = element.transitionOut;
	if (!transition) return null;

	const next = nextClipOf(
		editor.scenes.getActiveScene().tracks.main.elements,
		element.id,
	);
	if (!next) return null;

	return (
		<TransitionTabBody element={element} transition={transition} next={next} />
	);
}

function TransitionTabBody({
	element,
	transition,
	next,
}: {
	element: VideoElement | ImageElement;
	transition: Transition;
	next: VideoElement | ImageElement;
}) {
	const editor = useEditor();
	const mainElements = useEditor(
		(e) => e.scenes.getActiveScene().tracks.main.elements,
	);
	const preset = loadTransitionPresets().find(
		(candidate) => candidate.id === transition.presetId,
	);
	const title = preset?.name ?? transition.presetId;
	const defaultDuration =
		preset?.defaultDuration ?? DEFAULT_TRANSITION_DURATION;
	const limits = durationLimits(element.duration, next.duration);
	const pendingDurationRef = useRef(transition.duration);

	const commitDuration = (duration: Transition["duration"]) => {
		editor.command.execute({
			command: new UpdateTransitionCommand({
				elementId: element.id,
				duration,
			}),
		});
	};

	const durationDraft = usePropertyDraft({
		displayValue: secondsToDisplay(transition.duration),
		parse: (input) => parseSecondsInput(input, element.duration, next.duration),
		onPreview: (duration) => {
			pendingDurationRef.current = duration;
		},
		onCommit: () => {
			commitDuration(pendingDurationRef.current);
		},
	});

	const handleApplyToAll = () => {
		if (!preset) return;
		const command = new ApplyTransitionToAllCommand({
			preset,
			duration: transition.duration,
		});
		editor.command.execute({ command });
		if (command.refusal) {
			toast.error(TRANSITION_MESSAGES[command.refusal]);
			return;
		}
		const count = transitionCount({
			elements: editor.scenes.getActiveScene().tracks.main.elements,
		});
		toast.success(appliedToAllLabel({ count, presetName: preset.name }));
	};

	const handleRemove = () => {
		editor.command.execute({
			command: new RemoveTransitionCommand({ elementId: element.id }),
		});
	};

	const handleRemoveAll = () => {
		const command = new RemoveAllTransitionsCommand();
		editor.command.execute({ command });
		const removedCount = command.removedCount;
		if (removedCount === 0) {
			toast.info("No transitions to remove.");
			return;
		}
		toast.success(
			`Removed ${removedCount} transition${removedCount === 1 ? "" : "s"}`,
		);
	};

	const handleLengthToAll = () => {
		const command = new SetAllTransitionDurationsCommand({
			duration: transition.duration,
		});
		editor.command.execute({ command });
		const { changedCount: c, refusedCount: r } = command;
		if (c === 0 && r === 0) {
			toast.info("No transitions to change.");
			return;
		}
		if (c === 0) {
			toast.error(
				`This length does not fit ${r === 1 ? "the other cut" : `any of the ${r} cuts`}.`,
			);
			return;
		}
		toast.success(
			`Length set on ${c} transition${c === 1 ? "" : "s"}` +
				(r > 0 ? `, ${r} too short to fit` : ""),
		);
	};

	return (
		<Section collapsible sectionKey={`${element.id}:transition`}>
			<SectionHeader>
				<SectionTitle>Transition</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<SectionFields>
					<SectionField label="Type">
						<span className="text-sm">{title}</span>
					</SectionField>
					<SectionField label="Duration">
						<NumberField
							icon={<HugeiconsIcon icon={Clock01Icon} />}
							value={durationDraft.displayValue}
							suffix="s"
							scrubRanges={[
								{ from: limits.min, to: limits.max, pixelsPerUnit: 80 },
							]}
							scrubClamp={{ min: limits.min, max: limits.max }}
							onFocus={() => {
								pendingDurationRef.current = transition.duration;
								durationDraft.onFocus();
							}}
							onChange={durationDraft.onChange}
							onBlur={durationDraft.onBlur}
							onScrub={durationDraft.scrubTo}
							onScrubEnd={durationDraft.commitScrub}
							onReset={() =>
								commitDuration(
									clampTyped(
										defaultDuration / TICKS_PER_SEC,
										element.duration,
										next.duration,
									),
								)
							}
							isDefault={transition.duration === defaultDuration}
						/>
					</SectionField>
					<div className="flex items-center justify-between">
						<Button
							variant="secondary"
							size="sm"
							disabled={!preset}
							onClick={handleApplyToAll}
						>
							Apply to all
						</Button>
						<div className="flex items-center gap-2">
							<Button variant="ghost" size="sm" onClick={handleRemove}>
								Remove
							</Button>
							<Button variant="ghost" size="sm" onClick={handleRemoveAll}>
								Remove all
							</Button>
							<Button variant="ghost" size="sm" onClick={handleLengthToAll}>
								Use this length for all
							</Button>
						</div>
					</div>
					<p className="text-muted-foreground text-xs">
						{transitionCountLabel({
							count: transitionCount({ elements: mainElements }),
						})}
					</p>
				</SectionFields>
			</SectionContent>
		</Section>
	);
}
