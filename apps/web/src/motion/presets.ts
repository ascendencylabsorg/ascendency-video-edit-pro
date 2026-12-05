import type { NormalizedCubicBezier } from "../animation/types";

/** Which end of the clip an animation lives at. */
export type MotionPhase = "in" | "out";

/**
 * The animation presets offered for the in/out lists, in the order they are
 * shown.
 */
export type MotionPresetId =
	| "fade"
	| "slide-left"
	| "slide-right"
	| "slide-up"
	| "slide-down"
	| "zoom"
	| "pop"
	| "spin"
	| "zoom-out"
	| "rotate"
	| "swing"
	| "fade-left"
	| "fade-right"
	| "fade-up"
	| "fade-down"
	| "squeeze"
	| "drop-in"
	| "rise-up"
	| "spin-in"
	| "diagonal-in-tl"
	| "diagonal-in-br"
	| "zoom-bounce"
	| "tilt-in"
	| "fade-zoom"
	| "squeeze-tall"
	| "roll-left"
	| "roll-right"
	| "grow"
	| "shrink"
	| "tilt-in-right"
	| "diagonal-in-tr"
	| "diagonal-in-bl"
	| "half-spin"
	| "stretch"
	| "corner-zoom"
	| "slide-zoom";

export interface MotionPreset {
	id: MotionPresetId;
	label: string;
}

export const MOTION_PRESETS: readonly MotionPreset[] = [
	{ id: "fade", label: "Fade" },
	{ id: "slide-left", label: "Slide left" },
	{ id: "slide-right", label: "Slide right" },
	{ id: "slide-up", label: "Slide up" },
	{ id: "slide-down", label: "Slide down" },
	{ id: "zoom", label: "Zoom" },
	{ id: "pop", label: "Pop" },
	{ id: "spin", label: "Spin" },
	{ id: "zoom-out", label: "Zoom out" },
	{ id: "rotate", label: "Rotate" },
	{ id: "swing", label: "Swing" },
	{ id: "fade-left", label: "Fade left" },
	{ id: "fade-right", label: "Fade right" },
	{ id: "fade-up", label: "Fade up" },
	{ id: "fade-down", label: "Fade down" },
	{ id: "squeeze", label: "Squeeze" },
	{ id: "drop-in", label: "Drop in" },
	{ id: "rise-up", label: "Rise up" },
	{ id: "spin-in", label: "Spin in" },
	{ id: "diagonal-in-tl", label: "Diagonal in (top left)" },
	{ id: "diagonal-in-br", label: "Diagonal in (bottom right)" },
	{ id: "zoom-bounce", label: "Zoom bounce" },
	{ id: "tilt-in", label: "Tilt in" },
	{ id: "fade-zoom", label: "Fade zoom" },
	{ id: "squeeze-tall", label: "Squeeze tall" },
	{ id: "roll-left", label: "Roll left" },
	{ id: "roll-right", label: "Roll right" },
	{ id: "grow", label: "Grow" },
	{ id: "shrink", label: "Shrink" },
	{ id: "tilt-in-right", label: "Tilt in (right)" },
	{ id: "diagonal-in-tr", label: "Diagonal in (top right)" },
	{ id: "diagonal-in-bl", label: "Diagonal in (bottom left)" },
	{ id: "half-spin", label: "Half spin" },
	{ id: "stretch", label: "Stretch" },
	{ id: "corner-zoom", label: "Zoom from corner" },
	{ id: "slide-zoom", label: "Slide zoom" },
];

/** How long an animation runs when the caller does not say. */
export const DEFAULT_MOTION_SECONDS = 0.5;

/** Used for "in": starts fast and settles softly onto the resting pose. */
export const EASE_OUT: NormalizedCubicBezier = [0, 0, 0.2, 1];

/** Used for "out": leaves softly and accelerates away. */
export const EASE_IN: NormalizedCubicBezier = [0.8, 0, 1, 1];
