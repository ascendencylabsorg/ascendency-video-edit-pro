/**
 * Plans the music ducking envelope from detected speech ranges.
 *
 * Order D7 gives us the speech ranges; this turns them into a list of
 * (time, gain) points on the music clip's own timeline, which a later order
 * converts to volume keyframes. The envelope dips under every phrase, holds
 * for a moment, and eases back up — and phrases that sit close together share
 * one dip so the music does not pump up and down between them.
 *
 * Pure: no Web Audio, no keyframes, no store.
 */

export interface DuckingOptions {
	depthDb?: number;
	attackSeconds?: number;
	releaseSeconds?: number;
	holdSeconds?: number;
}

export const DEFAULT_DUCKING = {
	depthDb: -12,
	attackSeconds: 0.25,
	releaseSeconds: 0.6,
	holdSeconds: 0.3,
} as const;

export interface GainPoint {
	/** Seconds on the music's own timeline. */
	time: number;
	/** Gain in dB; never above 0. */
	gainDb: number;
}

interface TimeRange {
	start: number;
	end: number;
}

const TIME_EPSILON = 1e-9;

const resolveOptions = (options: DuckingOptions) => ({
	depthDb: options.depthDb ?? DEFAULT_DUCKING.depthDb,
	attackSeconds: options.attackSeconds ?? DEFAULT_DUCKING.attackSeconds,
	releaseSeconds: options.releaseSeconds ?? DEFAULT_DUCKING.releaseSeconds,
	holdSeconds: options.holdSeconds ?? DEFAULT_DUCKING.holdSeconds,
});

/**
 * Turns speech ranges into the gain envelope for the music track.
 *
 * The result always starts at time 0 and ends at `duration`, with strictly
 * increasing times. With no speech there is nothing to duck, so the envelope
 * is flat at 0 dB.
 */
export function planDucking({
	speech,
	duration,
	options = {},
}: {
	speech: { start: number; end: number }[];
	duration: number;
	options?: DuckingOptions;
}): GainPoint[] {
	const { depthDb, attackSeconds, releaseSeconds, holdSeconds } =
		resolveOptions(options);

	if (!Number.isFinite(duration) || duration <= 0) {
		throw new RangeError("duration must be a finite number greater than 0");
	}
	if (!Number.isFinite(depthDb) || depthDb > 0) {
		throw new RangeError("depthDb must be a finite number no greater than 0");
	}
	if (!Number.isFinite(attackSeconds) || attackSeconds < 0) {
		throw new RangeError("attackSeconds must be a finite, non-negative number");
	}
	if (!Number.isFinite(releaseSeconds) || releaseSeconds < 0) {
		throw new RangeError(
			"releaseSeconds must be a finite, non-negative number",
		);
	}
	if (!Number.isFinite(holdSeconds) || holdSeconds < 0) {
		throw new RangeError("holdSeconds must be a finite, non-negative number");
	}

	const ranges = mergeSpeech({
		speech,
		duration,
		holdSeconds,
		joinSeconds: attackSeconds + releaseSeconds,
	});

	if (ranges.length === 0) {
		return [
			{ time: 0, gainDb: 0 },
			{ time: duration, gainDb: 0 },
		];
	}

	const raw: GainPoint[] = [];

	for (const range of ranges) {
		// The attack ramp would start before the clip: either we are already
		// inside the dip at time 0, or we meet the ramp partway down.
		const rampStart = range.start - attackSeconds;
		if (rampStart < 0) {
			const gainDb =
				range.start <= 0
					? depthDb
					: depthDb * ((attackSeconds - range.start) / attackSeconds);
			raw.push({ time: 0, gainDb });
		} else {
			raw.push({ time: rampStart, gainDb: 0 });
		}

		raw.push({ time: range.start, gainDb: depthDb });
		raw.push({ time: range.end, gainDb: depthDb });
		const releaseEnd = range.end + releaseSeconds;
		if (releaseEnd > duration && releaseSeconds > 0) {
			// The release is cut off by the end of the clip: end on the gain
			// the ramp has reached by then, not on the full dip.
			const progress = (duration - range.end) / releaseSeconds;
			raw.push({ time: duration, gainDb: depthDb * (1 - progress) });
		} else {
			raw.push({ time: releaseEnd, gainDb: 0 });
		}
	}

	const points = dedupeByTime(
		raw
			.filter((point) => point.time <= duration)
			.map((point) => ({
				time: roundTime(point.time),
				gainDb: roundGain(point.gainDb),
			})),
	);

	if (points[0].time > 0) {
		points.unshift({ time: 0, gainDb: 0 });
	}

	const last = points[points.length - 1];
	if (last.time < duration) {
		points.push({ time: duration, gainDb: last.gainDb });
	}

	return points;
}

/**
 * Gain at an arbitrary time, linearly interpolated in dB and clamped to the
 * first and last point.
 */
// eslint-disable-next-line opencut/prefer-object-params -- reads as gainAt(points, time).
export function gainAt(points: GainPoint[], time: number): number {
	if (points.length === 0) return 0;

	const first = points[0];
	if (time <= first.time) return first.gainDb;

	for (let i = 1; i < points.length; i++) {
		const previous = points[i - 1];
		const current = points[i];
		if (time > current.time) continue;

		const span = current.time - previous.time;
		if (span <= 0) return current.gainDb;
		const ratio = (time - previous.time) / span;
		return previous.gainDb + (current.gainDb - previous.gainDb) * ratio;
	}

	return points[points.length - 1].gainDb;
}

/**
 * Clamps the speech ranges to the clip, extends each by the hold, then folds
 * together ranges that overlap or sit closer than a full attack + release so
 * one dip covers a run of close phrases.
 */
function mergeSpeech({
	speech,
	duration,
	holdSeconds,
	joinSeconds,
}: {
	speech: { start: number; end: number }[];
	duration: number;
	holdSeconds: number;
	joinSeconds: number;
}): TimeRange[] {
	const clamped = speech
		.filter(
			(range) => Number.isFinite(range.start) && Number.isFinite(range.end),
		)
		.map((range) => ({
			start: Math.min(Math.max(range.start, 0), duration),
			end: Math.min(Math.max(range.end, 0), duration),
		}))
		.filter((range) => range.end > range.start)
		.sort((a, b) => a.start - b.start)
		.map((range) => ({
			start: range.start,
			end: Math.min(range.end + holdSeconds, duration),
		}));

	const merged: TimeRange[] = [];
	for (const range of clamped) {
		const previous = merged[merged.length - 1];
		if (previous && range.start - previous.end < joinSeconds) {
			previous.end = Math.max(previous.end, range.end);
			continue;
		}
		merged.push({ ...range });
	}

	return merged;
}

/** Keeps the later point when adjacent points land on the same time. */
function dedupeByTime(points: GainPoint[]): GainPoint[] {
	const out: GainPoint[] = [];
	for (const point of points) {
		const previous = out[out.length - 1];
		if (previous && Math.abs(previous.time - point.time) < TIME_EPSILON) {
			out[out.length - 1] = point;
			continue;
		}
		out.push(point);
	}
	return out;
}

/** Times are rounded to the microsecond so equal times compare exactly. */
function roundTime(value: number): number {
	const rounded = Math.round(value * 1e6) / 1e6;
	return rounded === 0 ? 0 : rounded;
}

/** Gains are rounded to a hundredth of a dB. */
function roundGain(value: number): number {
	const rounded = Math.round(value * 100) / 100;
	return rounded === 0 ? 0 : rounded;
}
