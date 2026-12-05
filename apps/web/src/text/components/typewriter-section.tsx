"use client";

import { Button } from "@/components/ui/button";
import {
	Section,
	SectionContent,
	SectionFields,
	SectionHeader,
	SectionTitle,
} from "@/components/section";
import { useEditor } from "@/editor/use-editor";
import type { ElementAnimations } from "@/animation/types";
import type { TextElement } from "@/timeline";
import {
	mediaTimeFromSeconds,
	mediaTimeToSeconds,
	ZERO_MEDIA_TIME,
} from "@/wasm";

const TYPEWRITER_IN_SECONDS = 1;
const REVEAL_PATH = "reveal";
const REVEAL_FULL = 100;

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
			</SectionContent>
		</Section>
	);
}
