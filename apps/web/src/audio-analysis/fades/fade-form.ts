import type { FadeShape } from "./curves";

export const FADE_SHAPE_LABELS: Record<FadeShape, string> = {
	linear: "Linear",
	"equal-power": "Smooth",
	logarithmic: "Natural",
	"s-curve": "S-curve",
};

export type FadeLengthId = "short" | "medium" | "long";

export const FADE_LENGTHS: readonly {
	id: FadeLengthId;
	label: string;
	seconds: number;
}[] = [
	{ id: "short", label: "Short", seconds: 0.2 },
	{ id: "medium", label: "Medium", seconds: 0.5 },
	{ id: "long", label: "Long", seconds: 2 },
];

/** Keeps a preset fade within half the clip, so in and out always fit. */
export function fadeLengthSeconds({
	seconds,
	durationSeconds,
}: {
	seconds: number;
	durationSeconds: number;
}): number {
	const limit = Math.floor((durationSeconds / 2) * 100) / 100;
	return Math.max(Math.min(seconds, limit), 0);
}

/** Clamps one fade length onto the room the other fade leaves, to 0.01 s. */
export function clampFadeInput({
	value,
	other,
	durationSeconds,
}: {
	value: number;
	other: number;
	durationSeconds: number;
}): number {
	if (Number.isNaN(value)) {
		return 0;
	}
	const limit = Math.max(Math.floor((durationSeconds - other) * 100) / 100, 0);
	const rounded = Math.round(value * 100) / 100;
	return Math.min(Math.max(rounded, 0), limit);
}

/** Reads "0.5", "0,5", "1.25s" or " 2 " as seconds; null when it is not one. */
export function parseFadeInput({ text }: { text: string }): number | null {
	const normalized = text
		.trim()
		.toLowerCase()
		.replace(/s$/, "")
		.replace(/,/g, ".");
	if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(normalized)) {
		return null;
	}
	const parsed = Number.parseFloat(normalized);
	if (!Number.isFinite(parsed) || parsed < 0) {
		return null;
	}
	return parsed;
}
