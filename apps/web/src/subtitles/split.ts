export const MIN_SPLIT_HALF_TICKS = 24_000;

export interface CaptionSplitRow {
	start: number;
	duration: number;
	text: string;
}

export interface CaptionSplitHalf {
	start: number;
	duration: number;
	text: string;
}

export interface CaptionSplitPlan {
	first: CaptionSplitHalf;
	second: CaptionSplitHalf;
}

function nearestSpaceIndex({
	text,
	at,
}: {
	text: string;
	at: number;
}): number | null {
	let best: number | null = null;

	for (let index = 0; index < text.length; index += 1) {
		if (text[index] !== " ") {
			continue;
		}
		if (best === null || Math.abs(index - at) < Math.abs(best - at)) {
			best = index;
		}
	}

	return best;
}

/**
 * Works out how to split one caption in two at `splitTicks`. The character
 * index is derived from the elapsed fraction of the caption, then moved to the
 * nearest space (ties go left) so no word is cut. Returns null when either
 * half would be shorter than 0.2 s or either half of the text would be empty.
 */
export function planCaptionSplit({
	row,
	splitTicks,
}: {
	row: CaptionSplitRow;
	splitTicks: number;
}): CaptionSplitPlan | null {
	if (!Number.isFinite(splitTicks)) {
		return null;
	}

	const { start, duration, text } = row;
	const end = start + duration;

	if (splitTicks - start < MIN_SPLIT_HALF_TICKS) {
		return null;
	}
	if (end - splitTicks < MIN_SPLIT_HALF_TICKS) {
		return null;
	}

	const charIndex = Math.round((text.length * (splitTicks - start)) / duration);
	const spaceIndex = nearestSpaceIndex({ text, at: charIndex });
	if (spaceIndex === null) {
		return null;
	}

	const firstText = text.slice(0, spaceIndex).trim();
	const secondText = text.slice(spaceIndex + 1).trim();
	if (firstText.length === 0 || secondText.length === 0) {
		return null;
	}

	return {
		first: { start, duration: splitTicks - start, text: firstText },
		second: { start: splitTicks, duration: end - splitTicks, text: secondText },
	};
}
