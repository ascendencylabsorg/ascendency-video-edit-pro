/**
 * Glue between the raw clip audio and the silence-removal planner.
 *
 * Detection (order D7) works on decoded samples in seconds; the planner (order
 * D9) works on timeline ticks. This is the one place both are wired together so
 * the UI only has to hand over samples and the clip's geometry.
 *
 * Pure: no Web Audio, no commands, no store.
 */
import { detectActivity } from "./activity/detect-activity";
import {
	planSilenceRemoval,
	type SilenceRemovalPlan,
} from "./activity/silence-removal";

export function planRemoveSilencesForElement({
	samples,
	sampleRate,
	element,
	fps,
}: {
	samples: Float32Array;
	sampleRate: number;
	element: {
		startTime: number;
		duration: number;
		trimStart: number;
		retime?: { rate?: number };
	};
	fps: { numerator: number; denominator: number };
}): SilenceRemovalPlan {
	const { silent } = detectActivity({ channels: [samples], sampleRate });

	return planSilenceRemoval({
		silent,
		startTime: element.startTime,
		duration: element.duration,
		trimStart: element.trimStart,
		rate: element.retime?.rate ?? 1,
		fps,
	});
}
