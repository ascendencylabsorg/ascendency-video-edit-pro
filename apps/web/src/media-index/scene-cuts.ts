import { histogramDistance } from "./histogram";

export interface SceneCutOptions {
	threshold?: number;
	minShotSeconds?: number;
	adaptiveWindow?: number;
	adaptiveFactor?: number;
}

export const SCENE_CUT_DEFAULTS = {
	threshold: 0.35,
	minShotSeconds: 0.5,
	adaptiveWindow: 8,
	adaptiveFactor: 3,
} as const;

export interface SceneCut {
	time: number;
	score: number;
}

const SCORE_PRECISION = 1e4;

function resolveOptions({ options }: { options?: SceneCutOptions }) {
	const threshold = options?.threshold ?? SCENE_CUT_DEFAULTS.threshold;
	const minShotSeconds =
		options?.minShotSeconds ?? SCENE_CUT_DEFAULTS.minShotSeconds;
	const adaptiveWindow =
		options?.adaptiveWindow ?? SCENE_CUT_DEFAULTS.adaptiveWindow;
	const adaptiveFactor =
		options?.adaptiveFactor ?? SCENE_CUT_DEFAULTS.adaptiveFactor;

	if (!Number.isFinite(threshold) || threshold <= 0 || threshold > 1) {
		throw new RangeError("threshold must be in (0, 1]");
	}
	if (!Number.isFinite(minShotSeconds) || minShotSeconds < 0) {
		throw new RangeError("minShotSeconds must be >= 0");
	}
	if (!Number.isInteger(adaptiveWindow) || adaptiveWindow < 1) {
		throw new RangeError("adaptiveWindow must be an integer >= 1");
	}
	if (!Number.isFinite(adaptiveFactor) || adaptiveFactor < 1) {
		throw new RangeError("adaptiveFactor must be >= 1");
	}

	return { threshold, minShotSeconds, adaptiveWindow, adaptiveFactor };
}

export function detectSceneCuts({
	histograms,
	times,
	options,
}: {
	histograms: Float32Array[];
	times: number[];
	options?: SceneCutOptions;
}): SceneCut[] {
	if (histograms.length !== times.length) {
		throw new RangeError(
			`histograms and times must have the same length (${histograms.length} !== ${times.length})`,
		);
	}

	for (let i = 1; i < times.length; i++) {
		if (!(times[i] > times[i - 1])) {
			throw new RangeError("times must be strictly increasing");
		}
	}

	const { threshold, minShotSeconds, adaptiveWindow, adaptiveFactor } =
		resolveOptions({ options });

	const distances: number[] = [];
	for (let i = 1; i < histograms.length; i++) {
		distances.push(
			histogramDistance({ a: histograms[i - 1], b: histograms[i] }),
		);
	}

	const candidates: SceneCut[] = [];
	for (let i = 1; i < histograms.length; i++) {
		const distance = distances[i - 1];
		if (distance < threshold) {
			continue;
		}

		const previousCount = i - 1;
		if (previousCount >= 2) {
			const windowStart = Math.max(0, previousCount - adaptiveWindow);
			let sum = 0;
			for (let j = windowStart; j < previousCount; j++) {
				sum += distances[j];
			}
			const mean = sum / (previousCount - windowStart);
			if (distance < adaptiveFactor * mean) {
				continue;
			}
		}

		candidates.push({
			time: times[i],
			score: Math.round(distance * SCORE_PRECISION) / SCORE_PRECISION,
		});
	}

	const cuts: SceneCut[] = [];
	let lastTime = times.length > 0 ? times[0] : 0;
	let lastScore = 0;

	for (const candidate of candidates) {
		const tooClose = candidate.time - lastTime < minShotSeconds;
		// A first shot shorter than minShotSeconds is not a shot: the start of
		// the footage is a fixed boundary that no cut can replace.
		if (tooClose && cuts.length === 0) {
			continue;
		}
		if (tooClose && candidate.score <= lastScore) {
			continue;
		}
		if (tooClose) {
			cuts.pop();
		}

		cuts.push(candidate);
		lastTime = candidate.time;
		lastScore = candidate.score;
	}

	return cuts;
}

export function shotsFromCuts({
	cuts,
	duration,
}: {
	cuts: SceneCut[];
	duration: number;
}): { start: number; end: number }[] {
	const shots: { start: number; end: number }[] = [];
	let start = 0;

	for (const cut of cuts) {
		shots.push({ start, end: cut.time });
		start = cut.time;
	}

	shots.push({ start, end: duration });
	return shots;
}
