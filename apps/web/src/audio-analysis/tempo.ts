/**
 * Autocorrelation tempo estimation with a log-Gaussian prior around 120 BPM.
 */

export const MIN_BPM = 60;
export const MAX_BPM = 200;

const PRIOR_BPM = 120;

export interface TempoEstimate {
	bpm: number;
	confidence: number;
}

const lagWeight = ({
	lag,
	hopSeconds,
}: {
	lag: number;
	hopSeconds: number;
}): number => {
	const bpm = 60 / (lag * hopSeconds);
	const octaves = Math.log2(bpm / PRIOR_BPM);
	return Math.exp(-0.5 * (octaves * octaves));
};

const clamp = ({
	value,
	min,
	max,
}: {
	value: number;
	min: number;
	max: number;
}): number => (value < min ? min : value > max ? max : value);

export function estimateTempo({
	envelope,
	hopSeconds,
}: {
	envelope: Float32Array;
	hopSeconds: number;
}): TempoEstimate {
	const n = envelope.length;
	if (n === 0) return { bpm: 0, confidence: 0 };

	let energy = 0;
	for (let i = 0; i < n; i++) energy += (envelope[i] as number) ** 2;
	if (energy === 0) return { bpm: 0, confidence: 0 };

	const ac0 = energy / n;

	const cache = new Map<number, number>();
	/** Unbiased autocorrelation at a whole-hop lag. */
	const acAt = (lag: number): number => {
		const cached = cache.get(lag);
		if (cached !== undefined) return cached;
		let value = 0;
		if (lag > 0 && lag < n) {
			let sum = 0;
			for (let i = 0; i < n - lag; i++) {
				sum += (envelope[i] as number) * (envelope[i + lag] as number);
			}
			value = sum / (n - lag);
		}
		cache.set(lag, value);
		return value;
	};

	/**
	 * Correlation energy around a lag: the autocorrelation integrated over one
	 * hop either side, so a tempo is scored on how much periodic energy it
	 * explains rather than on how luckily its period divides into whole hops.
	 * A 34.45-hop period splits its correlation between lags 34 and 35 while
	 * its double period lands almost exactly on lag 69 and would otherwise
	 * take the argmax and report half the tempo.
	 */
	const lagEnergy = (lag: number): number =>
		(acAt(lag - 1) + acAt(lag) + acAt(lag + 1)) / 3;

	const minLag = Math.max(1, Math.round(60 / (MAX_BPM * hopSeconds)));
	const maxLag = Math.min(n - 1, Math.round(60 / (MIN_BPM * hopSeconds)));
	if (maxLag < minLag) return { bpm: 0, confidence: 0 };

	const score = (lag: number): number =>
		lagEnergy(lag) * lagWeight({ lag, hopSeconds });

	let bestLag = minLag;
	let bestScore = Number.NEGATIVE_INFINITY;
	for (let lag = minLag; lag <= maxLag; lag++) {
		const candidate = score(lag);
		if (candidate > bestScore) {
			bestScore = candidate;
			bestLag = lag;
		}
	}

	let refinedLag = bestLag;
	const hasNeighbours = bestLag - 1 >= minLag && bestLag + 1 <= maxLag;
	if (hasNeighbours) {
		const y0 = score(bestLag - 1);
		const y1 = bestScore;
		const y2 = score(bestLag + 1);
		const denominator = y0 - 2 * y1 + y2;
		if (denominator !== 0) {
			const delta = (0.5 * (y0 - y2)) / denominator;
			if (Number.isFinite(delta)) refinedLag = bestLag + delta;
		}
	}

	if (refinedLag <= 0) return { bpm: 0, confidence: 0 };

	const bpm = Math.round((60 / (refinedLag * hopSeconds)) * 10) / 10;
	const confidence = clamp({ value: acAt(bestLag) / ac0, min: 0, max: 1 });
	return { bpm, confidence };
}
