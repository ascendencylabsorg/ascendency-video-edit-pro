import { type FadeShape, fadeInGain, fadeOutGain } from "./curves";

/** Fade keyframe resolution: one point every 1/20 s. */
export const FADE_POINTS_PER_SECOND = 20;

export interface FadeGainPoint {
	time: number;
	gainDb: number;
}

function roundTime({ time }: { time: number }): number {
	return Math.round(time * 1e6) / 1e6;
}

function gainToDb({ gain }: { gain: number }): number {
	return Math.max(20 * Math.log10(Math.max(gain, 1e-3)), -60);
}

function assertFiniteNonNegative({
	value,
	name,
}: {
	value: number;
	name: string;
}): void {
	if (!Number.isFinite(value) || value < 0) {
		throw new RangeError(`${name} must be a finite number of 0 or more`);
	}
}

function fadeTimes({ from, to }: { from: number; to: number }): number[] {
	const step = 1 / FADE_POINTS_PER_SECOND;
	const times: number[] = [];
	for (let index = 0; ; index++) {
		const time = from + index * step;
		if (time >= to) {
			break;
		}
		times.push(time);
	}
	times.push(to);
	return times;
}

/**
 * Turns a fade-in and a fade-out into volume keyframe points (seconds from the
 * clip start, dB relative to unity) that a command can write onto a clip.
 * Pure: numbers in, a new array out.
 */
export function fadeGainPoints({
	shape,
	inSeconds,
	outSeconds,
	durationSeconds,
}: {
	shape: FadeShape;
	inSeconds: number;
	outSeconds: number;
	durationSeconds: number;
}): FadeGainPoint[] {
	assertFiniteNonNegative({ value: inSeconds, name: "inSeconds" });
	assertFiniteNonNegative({ value: outSeconds, name: "outSeconds" });
	if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
		throw new RangeError(
			"durationSeconds must be a finite number greater than 0",
		);
	}

	const { inSeconds: fadeInSeconds, outSeconds: fadeOutSeconds } =
		clampFadeSeconds({ inSeconds, outSeconds, durationSeconds });

	const points: FadeGainPoint[] = [];

	if (fadeInSeconds > 0) {
		for (const time of fadeTimes({ from: 0, to: fadeInSeconds })) {
			points.push({
				time: roundTime({ time }),
				gainDb: gainToDb({
					gain: fadeInGain({ shape, x: time / fadeInSeconds }),
				}),
			});
		}
	}

	if (fadeOutSeconds > 0) {
		const fadeOutStart = durationSeconds - fadeOutSeconds;
		for (const time of fadeTimes({ from: fadeOutStart, to: durationSeconds })) {
			points.push({
				time: roundTime({ time }),
				gainDb: gainToDb({
					gain: fadeOutGain({
						shape,
						x: (time - fadeOutStart) / fadeOutSeconds,
					}),
				}),
			});
		}
	}

	const sorted = points.sort((left, right) => left.time - right.time);
	const deduped: FadeGainPoint[] = [];
	for (const point of sorted) {
		const previous = deduped[deduped.length - 1];
		if (previous && previous.time === point.time) {
			continue;
		}
		deduped.push(point);
	}
	return deduped;
}

/** Clamps a fade pair the same way fadeGainPoints does, so ranges agree. */
export function clampFadeSeconds({
	inSeconds,
	outSeconds,
	durationSeconds,
}: {
	inSeconds: number;
	outSeconds: number;
	durationSeconds: number;
}): { inSeconds: number; outSeconds: number } {
	let fadeInSeconds = Math.min(inSeconds, durationSeconds);
	let fadeOutSeconds = Math.min(outSeconds, durationSeconds);
	const requested = fadeInSeconds + fadeOutSeconds;
	if (requested > durationSeconds) {
		const scale = durationSeconds / requested;
		fadeInSeconds *= scale;
		fadeOutSeconds *= scale;
	}
	return { inSeconds: fadeInSeconds, outSeconds: fadeOutSeconds };
}
