export const SAMPLE_DEFAULTS = { fps: 4, maxFrames: 3600, width: 64 } as const;

const MICROS = 1e6;

/**
 * Times to sample a clip, in seconds, strictly increasing and inside
 * [0, duration). When the requested rate would need more than `maxFrames`
 * frames the rate is lowered evenly so exactly `maxFrames` frames span the clip.
 */
export function planSampleTimes({
	duration,
	fps = SAMPLE_DEFAULTS.fps,
	maxFrames = SAMPLE_DEFAULTS.maxFrames,
}: {
	duration: number;
	fps?: number;
	maxFrames?: number;
}): number[] {
	if (!Number.isFinite(duration) || duration < 0) {
		throw new RangeError("duration must be a finite, non-negative number");
	}
	if (!Number.isFinite(fps) || fps <= 0) {
		throw new RangeError("fps must be a finite, positive number");
	}
	if (!Number.isInteger(maxFrames) || maxFrames < 1) {
		throw new RangeError("maxFrames must be a positive integer");
	}
	if (duration === 0) return [];

	let step = 1 / fps;
	let count = Math.ceil(duration * fps);
	// Floating point can push an exact multiple up a frame; keep every time
	// strictly inside the clip.
	while (count > 0 && (count - 1) * step >= duration) count -= 1;
	if (count > maxFrames) {
		count = maxFrames;
		step = duration / count;
	}

	return Array.from(
		{ length: count },
		(_unused, index) => Math.round(index * step * MICROS) / MICROS,
	);
}

/** Sampling size for a video: at most `width`, keeping the aspect ratio. */
export function sampleSize({
	videoWidth,
	videoHeight,
	width = SAMPLE_DEFAULTS.width,
}: {
	videoWidth: number;
	videoHeight: number;
	width?: number;
}): { width: number; height: number } {
	const sizes: [string, number][] = [
		["videoWidth", videoWidth],
		["videoHeight", videoHeight],
		["width", width],
	];
	for (const [name, value] of sizes) {
		if (!Number.isFinite(value) || value <= 0) {
			throw new RangeError(`${name} must be a positive number`);
		}
	}

	const outWidth = Math.min(width, videoWidth);
	return {
		width: outWidth,
		height: Math.max(1, Math.round((outWidth * videoHeight) / videoWidth)),
	};
}
