export const WIPE_MIN = 0.02;
export const WIPE_MAX = 0.98;
export const WIPE_DEFAULT = 0.5;

export function clampWipe({ value }: { value: number }): number {
	if (Number.isNaN(value)) {
		return WIPE_DEFAULT;
	}

	return Math.min(WIPE_MAX, Math.max(WIPE_MIN, value));
}

export function wipeFromPointer({
	clientX,
	left,
	width,
}: {
	clientX: number;
	left: number;
	width: number;
}): number {
	if (width <= 0) {
		return WIPE_DEFAULT;
	}

	return clampWipe({ value: (clientX - left) / width });
}

/** Keeps the part of the overlay left of the wipe line. */
export function wipeClipPath({ wipe }: { wipe: number }): string {
	return `inset(0 ${((1 - wipe) * 100).toFixed(2)}% 0 0)`;
}
