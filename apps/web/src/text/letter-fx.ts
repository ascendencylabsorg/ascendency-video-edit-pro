export const LETTER_FX = [
	"none",
	"fade",
	"rise",
	"drop",
	"pop",
	"wave",
] as const;
export type LetterFx = (typeof LETTER_FX)[number];

export interface LetterState {
	/** Opacity multiplier, 0..1. */
	alpha: number;
	/** Vertical offset in em; positive is lower on screen. */
	dy: number;
	/** Scale about the glyph centre, 1 = untouched. */
	scale: number;
}

/** How many letters are moving at the same time. */
const SPREAD = 3;

/** Narrow an untrusted param value to a letter animation preset. */
export function readLetterFx({ value }: { value: unknown }): LetterFx {
	switch (value) {
		case "fade":
		case "rise":
		case "drop":
		case "pop":
		case "wave":
			return value;
		default:
			return "none";
	}
}

/**
 * Per-letter paint state for a block of `count` letters at `progress` percent.
 * Letters start one after another, `SPREAD` of them in flight at once, so the
 * stencil eases each letter in over its own p without ever pausing the run.
 */
export function letterStates({
	count,
	progress,
	fx,
}: {
	count: number;
	progress: number;
	fx: LetterFx;
}): LetterState[] {
	if (count <= 0) {
		return [];
	}

	const percent = Number.isFinite(progress) ? progress : 100;
	const P = Math.min(100, Math.max(0, percent)) / 100;
	const span = count + SPREAD - 1;

	return Array.from({ length: count }, (_, index) => {
		const p = Math.min(1, Math.max(0, (P * span - index) / SPREAD));
		const e = p * (2 - p);
		switch (fx) {
			case "fade":
				return { alpha: e, dy: 0, scale: 1 };
			case "rise":
				return { alpha: e, dy: (1 - e) * 0.6, scale: 1 };
			case "drop":
				return { alpha: e, dy: -(1 - e) * 0.6, scale: 1 };
			case "pop":
				return { alpha: e, dy: 0, scale: 0.4 + 0.6 * e };
			case "wave":
				return { alpha: 1, dy: -0.25 * Math.sin(Math.PI * p), scale: 1 };
			default:
				return { alpha: 1, dy: 0, scale: 1 };
		}
	});
}
