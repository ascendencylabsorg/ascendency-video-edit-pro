import { isScalarChannel } from "@/animation/interpolation";
import { isLeafChannelData } from "@/animation/channel-data";
import { resolveNumberAtTime } from "@/animation/values";
import type { ScalarAnimationKey } from "@/animation/types";
import { getElementVolume, type AudioCapableElement } from "@/timeline/audio-state";
import { mediaTime, TICKS_PER_SECOND } from "@/wasm";
import type { DuckMusicOperation } from "./audio-operation";

interface Point { time: number; db: number }

/** Compose a dB envelope with existing automation; keep other channels and the input immutable. */
function withEnvelope<T extends AudioCapableElement>({ element, points }: { element: T; points: Point[] }): T {
	const times = new Set([0, element.duration, ...points.map((point) => Math.round(point.time))]);
	const existing = element.animations?.volume;
	if (existing && isLeafChannelData(existing) && isScalarChannel(existing)) {
		for (const [index, key] of existing.keys.entries()) {
			times.add(key.time);
			const next = existing.keys[index + 1];
			// Preserve curved legacy automation by sampling it; linear dB channels compose exactly.
			if (key.segmentToNext === "bezier" && next) {
				for (let time: number = key.time; time < next.time; time += TICKS_PER_SECOND / 100) times.add(Math.round(time));
			}
			if (key.segmentToNext === "step" && next) times.add(Math.max(0, next.time - 1));
		}
	}
	const sortedPoints = [...points].sort((a, b) => a.time - b.time);
	const keys: ScalarAnimationKey[] = [...times].filter((time) => time >= 0 && time <= element.duration).sort((a, b) => a - b).map((time) => {
		const nextIndex = sortedPoints.findIndex((point) => point.time > time);
		const left = sortedPoints[nextIndex < 0 ? sortedPoints.length - 1 : Math.max(0, nextIndex - 1)];
		const right = sortedPoints[nextIndex < 0 ? sortedPoints.length - 1 : nextIndex];
		const fraction = right.time === left.time ? 0 : Math.max(0, (time - left.time) / (right.time - left.time));
		const db = left.db + (right.db - left.db) * fraction;
		const baseline = resolveNumberAtTime({ baseValue: getElementVolume({ element }), animations: element.animations, propertyPath: "volume", localTime: time });
		return { id: `audio_${element.id}_${time}`, time: mediaTime({ ticks: time }), value: Math.max(-60, baseline + db), segmentToNext: "linear", tangentMode: "broken" };
	});
	return { ...element, animations: { ...element.animations, volume: { keys } } };
}

/** Linear-amplitude fades represented by dB keys, as consumed by the real preview and export mixer. */
export function stageAudioFades<T extends AudioCapableElement>({
	element, fadeInSeconds = 0, fadeOutSeconds = 0,
}: { element: T; fadeInSeconds?: number; fadeOutSeconds?: number }): T {
	if (fadeInSeconds <= 0 && fadeOutSeconds <= 0) return element;
	const fadeIn = Math.min(element.duration, fadeInSeconds * TICKS_PER_SECOND);
	const fadeOut = Math.min(element.duration, fadeOutSeconds * TICKS_PER_SECOND);
	const times = new Set([0, element.duration]);
	for (let i = 0; i <= 32; i++) {
		if (fadeIn) times.add(Math.round(fadeIn * i / 32));
		if (fadeOut) times.add(Math.round(element.duration - fadeOut * i / 32));
	}
	const points = [...times].map((time) => ({ time, db: 20 * Math.log10(Math.max(0.001,
		Math.min(1, fadeIn ? time / fadeIn : 1) * Math.min(1, fadeOut ? (element.duration - time) / fadeOut : 1))) }));
	return withEnvelope({ element, points });
}

export function stageDuckMusic<T extends AudioCapableElement>({ element, operation }: { element: T; operation: DuckMusicOperation }): T {
	const attack = operation.attackSeconds * TICKS_PER_SECOND;
	const release = operation.releaseSeconds * TICKS_PER_SECOND;
	const spans = operation.speechSpans.map((span) => ({
		start: span.start * TICKS_PER_SECOND - element.startTime,
		end: span.end * TICKS_PER_SECOND - element.startTime,
	})).filter((span) => span.end + release > 0 && span.start - attack < element.duration).sort((a, b) => a.start - b.start);
	// Merge nearby speech so word gaps do not pump the music up and down.
	const merged: typeof spans = [];
	for (const span of spans) {
		const previous = merged.at(-1);
		if (previous && span.start - attack <= previous.end + release) previous.end = Math.max(previous.end, span.end);
		else merged.push({ ...span });
	}
	if (!merged.length) return element;
	const gainAt = ({ time }: { time: number }) => merged.reduce((reduction, span) => {
		const value = time < span.start ? Math.max(0, 1 - (span.start - time) / attack)
			: time <= span.end ? 1 : Math.max(0, 1 - (time - span.end) / release);
		return Math.max(reduction, value);
	}, 0);
	const times = new Set([0, element.duration, ...merged.flatMap((span) => [span.start - attack, span.start, span.end, span.end + release])]);
	return withEnvelope({ element, points: [...times].filter((time) => time >= 0 && time <= element.duration)
		.map((time) => ({ time, db: -operation.reductionDb * gainAt({ time }) })) });
}
