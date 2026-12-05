/** A shot shorter than this is folded into the shot beside it, in seconds. */
const MIN_SHOT_SECONDS = 0.2;

export interface PacingClip {
	id: string;
	duration: number;
}

export interface PacingPiece {
	clipId: string;
	duration: number;
}

/**
 * Folds shots shorter than `MIN_SHOT_SECONDS` into the shot beside them: into
 * the one before, or into the one after when the short shot comes first.
 */
function mergeShortShots({ shots }: { shots: number[] }): number[] {
	const merged: number[] = [];
	let carry = 0;

	for (const shot of shots) {
		const length = shot + carry;
		carry = 0;

		if (length >= MIN_SHOT_SECONDS) {
			merged.push(length);
			continue;
		}
		if (merged.length === 0) {
			carry = length;
			continue;
		}
		merged[merged.length - 1] += length;
	}

	if (carry > 0) {
		if (merged.length === 0) {
			merged.push(carry);
		} else {
			merged[merged.length - 1] += carry;
		}
	}

	return merged;
}

/**
 * Shot lengths in seconds between 0, each cut and `duration` — the pacing a
 * reference edit cuts at. Cuts outside the video are ignored.
 */
export function shotLengths({
	cuts,
	duration,
}: {
	cuts: number[];
	duration: number;
}): number[] {
	const boundaries = [
		...new Set(cuts.filter((cut) => cut > 0 && cut < duration)),
	].sort((left, right) => left - right);

	const shots: number[] = [];
	let previous = 0;
	for (const boundary of [...boundaries, duration]) {
		shots.push(boundary - previous);
		previous = boundary;
	}

	return mergeShortShots({ shots });
}

/**
 * Maps each shot onto a clip, cycling through `clips` in timeline order and
 * taking each piece from the front of its clip. A piece never outlasts its
 * clip, so a short clip makes a short piece instead of repeating.
 */
export function planPacing({
	shots,
	clips,
}: {
	shots: number[];
	clips: PacingClip[];
}): PacingPiece[] {
	if (shots.length === 0 || clips.length === 0) {
		return [];
	}

	const plan: PacingPiece[] = [];
	for (const [index, shot] of shots.entries()) {
		const clip = clips[index % clips.length];
		if (!clip) {
			continue;
		}
		plan.push({ clipId: clip.id, duration: Math.min(shot, clip.duration) });
	}
	return plan;
}

/** The shot count and their average length, rounded to a tenth of a second. */
export function summary({ shots }: { shots: number[] }): {
	count: number;
	average: number;
} {
	const count = shots.length;
	if (count === 0) {
		return { count: 0, average: 0 };
	}

	const total = shots.reduce((sum, shot) => sum + shot, 0);
	return { count, average: Math.round((total / count) * 10) / 10 };
}
