/**
 * Two-frame blending, the way MLT's "frame blending", ffmpeg's tblend and
 * Kdenlive do it: when a slowed-down clip asks for a source time that falls
 * between two frames, show (1 - w) * A + w * B instead of the nearest frame.
 * Optical flow is a separate, later step.
 */

export interface FrameBlendPlan {
	/** Time of the earlier source frame, in seconds. */
	a: number;
	/** Time of the later source frame, in seconds. */
	b: number;
	/** How far the wanted time sits between `a` and `b`, in [0, 1]. */
	weight: number;
}

export function blendPlan({
	sourceSeconds,
	fps,
	rate,
}: {
	sourceSeconds: number;
	fps: number;
	rate: number;
}): FrameBlendPlan | null {
	// Only a slowed-down clip has source time to spare between two frames.
	if (!(rate < 1)) return null;
	if (!(fps > 0)) return null;
	if (!Number.isFinite(sourceSeconds) || sourceSeconds < 0) return null;

	const position = sourceSeconds * fps;
	const base = Math.floor(position);
	const weight = position - base;
	// Sitting almost exactly on a frame: one frame is exact enough.
	if (weight < 0.02 || weight > 0.98) return null;

	return { a: base / fps, b: (base + 1) / fps, weight };
}

export function shouldBlendFrames({
	params,
	rate,
}: {
	params: { frameBlend?: boolean };
	rate: number;
}): boolean {
	return params.frameBlend === true && rate < 1;
}
