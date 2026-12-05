import { frameStats, type FrameStats } from "@/colour/auto-adjust";
import {
	loadVideoElement,
	sampleFrames,
	sampleSize,
	videoFrameSource,
} from "@/media-index";
import { getSourceTimeAtClipTime } from "@/retime";
import { isRetimableElement, type VideoElement } from "@/timeline";
import { TICKS_PER_SECOND, type MediaTime } from "@/wasm";

/** One small frame is plenty for levels: Auto reads a summary, not detail. */
export const AUTO_ADJUST_SAMPLE_WIDTH = 160;

/**
 * Reads the clip's frame at the playhead's source time — one sample, 160 px wide, through the same
 * `@/media-index` helpers stabilise uses — and summarises it for Auto colour correction.
 */
export async function measureClipFrame({
	element,
	file,
	playheadTime,
}: {
	element: VideoElement;
	file: File;
	playheadTime: MediaTime;
}): Promise<FrameStats> {
	const { video, dispose } = await loadVideoElement({ file });
	try {
		const size = sampleSize({
			videoWidth: video.videoWidth,
			videoHeight: video.videoHeight,
			width: AUTO_ADJUST_SAMPLE_WIDTH,
		});
		const source = videoFrameSource({ video, ...size });
		const { frames } = await sampleFrames({
			source,
			times: [
				sourceSecondsAtPlayhead({
					element,
					playheadTime,
					duration: video.duration,
				}),
			],
		});
		const data = frames[0];
		if (!data) {
			throw new Error("This clip is too short to read a frame.");
		}
		return frameStats({ data, width: size.width, height: size.height });
	} finally {
		dispose();
	}
}

/**
 * The source second the playhead shows: the clip's own trim offset plus the retimed clip time, kept inside
 * the video's duration because a seek at exactly the end can fail.
 */
function sourceSecondsAtPlayhead({
	element,
	playheadTime,
	duration,
}: {
	element: VideoElement;
	playheadTime: MediaTime;
	duration: number;
}): number {
	const clipTime = Math.min(
		element.duration,
		Math.max(0, playheadTime - element.startTime),
	);
	const sourceTime = getSourceTimeAtClipTime({
		clipTime,
		retime: isRetimableElement(element) ? element.retime : undefined,
	});
	const seconds = (element.trimStart + sourceTime) / TICKS_PER_SECOND;
	return Math.max(0, Math.min(duration - 0.001, seconds));
}
