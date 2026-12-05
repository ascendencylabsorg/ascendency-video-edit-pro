"use client";

import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
	Section,
	SectionContent,
	SectionField,
	SectionFields,
	SectionHeader,
	SectionTitle,
} from "@/components/section";
import { useEditor } from "@/editor/use-editor";
import type { ElementAnimations } from "@/animation/types";
import type { TextElement } from "@/timeline";
import {
	BatchCommand,
	UpdateElementsCommand,
	UpsertKeyframeCommand,
} from "@/commands";
import type { LetterFx } from "@/text/letter-fx";
import {
	mediaTimeFromSeconds,
	mediaTimeToSeconds,
	ZERO_MEDIA_TIME,
} from "@/wasm";

const TYPEWRITER_IN_SECONDS = 1;
const REVEAL_PATH = "reveal";
const REVEAL_FULL = 100;
const LETTER_FX_PATH = "letterFx";
const LETTER_PROGRESS_PATH = "letterProgress";
const LETTER_PROGRESS_FULL = 100;

const LETTER_PRESETS: Array<{ fx: LetterFx; label: string }> = [
	{ fx: "fade", label: "Fade in" },
	{ fx: "rise", label: "Rise in" },
	{ fx: "drop", label: "Drop in" },
	{ fx: "pop", label: "Pop in" },
	{ fx: "wave", label: "Wave" },
];

export function TypewriterSection({
	element,
	trackId,
}: {
	element: TextElement;
	trackId: string;
}) {
	const editor = useEditor();

	const applyTypewriter = () => {
		const endTime = mediaTimeFromSeconds({
			seconds: Math.min(
				TYPEWRITER_IN_SECONDS,
				mediaTimeToSeconds({ time: element.duration }),
			),
		});
		if (endTime === ZERO_MEDIA_TIME) {
			return;
		}

		// Both keyframes land in one batch command, so this is a single undo step.
		editor.timeline.upsertKeyframes({
			keyframes: [
				{
					trackId,
					elementId: element.id,
					propertyPath: REVEAL_PATH,
					time: ZERO_MEDIA_TIME,
					value: 0,
				},
				{
					trackId,
					elementId: element.id,
					propertyPath: REVEAL_PATH,
					time: endTime,
					value: REVEAL_FULL,
				},
			],
		});
	};

	const removeTypewriter = () => {
		const baseReveal = element.params[REVEAL_PATH];
		if (
			element.animations?.[REVEAL_PATH] === undefined &&
			(baseReveal === undefined || baseReveal === REVEAL_FULL)
		) {
			return;
		}

		const animations: ElementAnimations = Object.fromEntries(
			Object.entries(element.animations ?? {}).filter(
				([propertyPath]) => propertyPath !== REVEAL_PATH,
			),
		);

		editor.timeline.updateElements({
			updates: [
				{
					trackId,
					elementId: element.id,
					patch: {
						params: { ...element.params, [REVEAL_PATH]: REVEAL_FULL },
						animations,
					},
				},
			],
		});
	};

	/** The preset and its two progress keyframes share one batch, so one undo step. */
	const applyLetterPreset = ({
		fx,
		label,
	}: {
		fx: LetterFx;
		label: string;
	}) => {
		const endTime = mediaTimeFromSeconds({
			seconds: Math.min(
				TYPEWRITER_IN_SECONDS,
				mediaTimeToSeconds({ time: element.duration }),
			),
		});
		if (endTime === ZERO_MEDIA_TIME) {
			return;
		}

		editor.command.execute({
			command: new BatchCommand([
				new UpdateElementsCommand({
					updates: [
						{
							trackId,
							elementId: element.id,
							patch: {
								params: { ...element.params, [LETTER_FX_PATH]: fx },
							},
						},
					],
				}),
				new UpsertKeyframeCommand({
					trackId,
					elementId: element.id,
					propertyPath: LETTER_PROGRESS_PATH,
					time: ZERO_MEDIA_TIME,
					value: 0,
				}),
				new UpsertKeyframeCommand({
					trackId,
					elementId: element.id,
					propertyPath: LETTER_PROGRESS_PATH,
					time: endTime,
					value: LETTER_PROGRESS_FULL,
				}),
			]),
		});
		toast.success(`${label} added`);
	};

	const removeLetterAnimation = () => {
		const baseFx = element.params[LETTER_FX_PATH];
		const baseProgress = element.params[LETTER_PROGRESS_PATH];
		if (
			element.animations?.[LETTER_PROGRESS_PATH] === undefined &&
			(baseFx === undefined || baseFx === "none") &&
			(baseProgress === undefined || baseProgress === LETTER_PROGRESS_FULL)
		) {
			return;
		}

		const animations: ElementAnimations = Object.fromEntries(
			Object.entries(element.animations ?? {}).filter(
				([propertyPath]) => propertyPath !== LETTER_PROGRESS_PATH,
			),
		);

		editor.timeline.updateElements({
			updates: [
				{
					trackId,
					elementId: element.id,
					patch: {
						params: {
							...element.params,
							[LETTER_FX_PATH]: "none",
							[LETTER_PROGRESS_PATH]: LETTER_PROGRESS_FULL,
						},
						animations,
					},
				},
			],
		});
		toast.success("Letter animation removed");
	};

	return (
		<Section sectionKey={`${element.id}:typewriter`}>
			<SectionHeader>
				<SectionTitle>Typewriter</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<SectionFields>
					<Button
						type="button"
						variant="secondary"
						size="sm"
						onClick={applyTypewriter}
					>
						Typewriter in
					</Button>
					<Button
						type="button"
						variant="outline"
						size="sm"
						onClick={removeTypewriter}
					>
						Remove typewriter
					</Button>
				</SectionFields>
				<SectionFields>
					<SectionField label="Letter animation">
						<div className="flex flex-wrap gap-1">
							{LETTER_PRESETS.map((preset) => (
								<Button
									key={preset.fx}
									type="button"
									variant="secondary"
									size="sm"
									onClick={() =>
										applyLetterPreset({
											fx: preset.fx,
											label: preset.label,
										})
									}
								>
									{preset.label}
								</Button>
							))}
							<Button
								type="button"
								variant="outline"
								size="sm"
								onClick={removeLetterAnimation}
							>
								Remove letter animation
							</Button>
						</div>
					</SectionField>
				</SectionFields>
			</SectionContent>
		</Section>
	);
}
