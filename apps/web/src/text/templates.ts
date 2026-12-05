import { planMotion, type MotionPlan, type MotionPresetId } from "@/motion";
import { restingValuesOf } from "@/motion/resting-values";
import { buildTextElement } from "@/timeline/element-utils";
import type { MediaTime } from "@/wasm";
import { textPresetRaw, type TextPresetId } from "./presets";

/**
 * A template is one existing style preset plus one existing In motion preset.
 * Both halves are presets the app already offers, so a template adds no new
 * look or animation of its own.
 */
export const TEXT_TEMPLATES: readonly {
	id: string;
	label: string;
	styleId: TextPresetId;
	motionPresetId: MotionPresetId;
}[] = [
	{
		id: "bold-pop",
		label: "Bold pop",
		styleId: "heading",
		motionPresetId: "pop",
	},
	{
		id: "soft-fade",
		label: "Soft fade",
		styleId: "default",
		motionPresetId: "fade",
	},
	{
		id: "neon-rise",
		label: "Neon rise",
		styleId: "neon",
		motionPresetId: "fade-up",
	},
	{
		id: "title-zoom",
		label: "Title zoom",
		styleId: "title-card",
		motionPresetId: "zoom",
	},
	{
		id: "outline-drop",
		label: "Outline drop",
		styleId: "outline",
		motionPresetId: "slide-down",
	},
	{
		id: "lower-third-rise",
		label: "Lower third rise",
		styleId: "lower-third",
		motionPresetId: "slide-up",
	},
];

/**
 * Builds the text clip a template inserts, plus the In animation plans for it.
 * The element is the same one the style tiles build, and the plans come from
 * the same planner the animations tab uses, so nothing here is new.
 */
export function planTemplate({
	template,
	startTime,
	canvas,
}: {
	template: (typeof TEXT_TEMPLATES)[number];
	startTime: MediaTime;
	canvas: { width: number; height: number };
}): { element: ReturnType<typeof buildTextElement>; plans: MotionPlan[] } {
	const element = buildTextElement({
		raw: textPresetRaw({ id: template.styleId }),
		startTime,
	});

	const plans = planMotion({
		presetId: template.motionPresetId,
		phase: "in",
		elementDuration: element.duration,
		resting: restingValuesOf({ params: element.params }),
		canvas,
	});

	return { element, plans };
}
