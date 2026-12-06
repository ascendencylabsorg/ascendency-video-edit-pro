/**
 * Glue between detected beats (source seconds, order D15) and the timeline
 * helpers that place marks and plan cuts (D17/D19).
 *
 * Pure: no Web Audio, no commands, no store.
 */
import {
	beatTimesOnTimeline,
	type BeatEvery,
} from "@/timeline/bookmarks/beat-bookmarks";
import { planBeatCuts } from "@/timeline/bookmarks/beat-cuts";

export function beatPlanForElement({
	beats,
	element,
	every,
	fps,
}: {
	beats: number[];
	element: {
		startTime: number;
		duration: number;
		trimStart: number;
		retime?: { rate?: number };
	};
	every: BeatEvery;
	fps: { numerator: number; denominator: number };
}): { markTimes: number[]; cutTimes: number[] } {
	const markTimes = beatTimesOnTimeline({
		beats,
		startTime: element.startTime,
		duration: element.duration,
		trimStart: element.trimStart,
		rate: element.retime?.rate ?? 1,
		every,
		fps,
	});

	const cutTimes = planBeatCuts({
		times: markTimes,
		startTime: element.startTime,
		duration: element.duration,
	});

	return { markTimes, cutTimes };
}

export function describeTempo({
	bpm,
	confidence,
}: {
	bpm: number;
	confidence: number;
}): string {
	if (bpm <= 0) return "No steady beat found";
	return `${Math.round(bpm)} BPM${confidence < 0.3 ? " (low confidence)" : ""}`;
}
