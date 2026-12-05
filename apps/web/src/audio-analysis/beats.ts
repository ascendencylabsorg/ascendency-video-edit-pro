/* eslint-disable opencut/prefer-object-params -- the signal-processing API is positional by design. */
/**
 * Ellis 2007 dynamic-programming beat tracker.
 *
 * Convention: the onset envelope holds one value per analysis frame, so a beat
 * at envelope frame `f` is at time `f * hopSeconds` exactly, with no extra
 * offset. The synthetic click track in the tests aligns to that convention.
 */
export const TIGHTNESS = 100;

export function trackBeats(
	envelope: Float32Array,
	hopSeconds: number,
	bpm: number,
): number[] {
	const n = envelope.length;
	if (bpm <= 0 || n === 0) return [];

	const period = 60 / (bpm * hopSeconds);
	if (!Number.isFinite(period) || period <= 0) return [];

	const score = new Float64Array(n);
	const back = new Int32Array(n);
	back.fill(-1);

	const halfPeriod = Math.ceil(period / 2);
	const lookBack = Math.floor(2 * period);

	for (let t = 0; t < n; t++) {
		let best = Number.NEGATIVE_INFINITY;
		let bestPrev = -1;
		const from = Math.max(0, t - lookBack);
		const to = t - halfPeriod;
		for (let prev = from; prev <= to; prev++) {
			const ratio = (t - prev) / period;
			const penalty = -TIGHTNESS * Math.log(ratio) * Math.log(ratio);
			const candidate = (score[prev] as number) + penalty;
			if (candidate > best) {
				best = candidate;
				bestPrev = prev;
			}
		}
		score[t] =
			(envelope[t] as number) + (bestPrev >= 0 ? Math.max(0, best) : 0);
		back[t] = best > 0 ? bestPrev : -1;
	}

	const tail = Math.max(0, n - Math.ceil(period));
	let start = tail;
	for (let t = tail; t < n; t++) {
		if ((score[t] as number) > (score[start] as number)) start = t;
	}

	const frames: number[] = [];
	let cursor = start;
	while (cursor >= 0) {
		frames.push(cursor);
		cursor = back[cursor] as number;
	}
	frames.reverse();

	return frames.map((frame) => frame * hopSeconds);
}
