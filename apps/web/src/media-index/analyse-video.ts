import { frameHistogram } from "./histogram";
import { type FrameSource, sampleFrames } from "./sample-frames";
import { planSampleTimes, sampleSize } from "./sample-times";
import {
	detectSceneCuts,
	type SceneCut,
	type SceneCutOptions,
} from "./scene-cuts";

/**
 * Finds scene cuts in a video by sampling it through a `FrameSource`, which the
 * caller builds at the size `sampleSize` reports. Nothing here touches a real
 * video element, so it runs the same in a test or a browser.
 */
export async function findSceneCuts({
	source,
	duration,
	videoWidth,
	videoHeight,
	signal,
	onProgress,
	options,
}: {
	source: FrameSource;
	duration: number;
	videoWidth: number;
	videoHeight: number;
	signal?: AbortSignal;
	onProgress?: (fraction: number) => void;
	options?: SceneCutOptions;
}): Promise<SceneCut[]> {
	const times = planSampleTimes({ duration });
	const { width, height } = sampleSize({ videoWidth, videoHeight });
	const { frames } = await sampleFrames({ source, times, signal, onProgress });
	const histograms = frames.map((rgba) =>
		frameHistogram({ rgba, width, height }),
	);

	return detectSceneCuts({ histograms, times, options });
}

/** Loads a file into a muted, inline video element ready for seeking. */
export function loadVideoElement({
	file,
}: {
	file: File;
}): Promise<{ video: HTMLVideoElement; dispose: () => void }> {
	return new Promise((resolve, reject) => {
		const video = document.createElement("video");
		const url = URL.createObjectURL(file);
		const dispose = () => {
			URL.revokeObjectURL(url);
			video.removeAttribute("src");
		};

		video.muted = true;
		video.playsInline = true;
		video.preload = "auto";
		video.addEventListener("loadeddata", () => resolve({ video, dispose }), {
			once: true,
		});
		video.addEventListener(
			"error",
			() => reject(new Error("This video could not be read.")),
			{ once: true },
		);
		video.src = url;
	});
}
