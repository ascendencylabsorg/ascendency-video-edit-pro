/** The two browser effects frame sampling needs, so tests can fake them. */
export interface FrameSource {
	seek: (seconds: number) => Promise<void>;
	draw: () => Uint8ClampedArray;
}

/** Seeks and draws each time in turn. Seeks are sequential, never parallel. */
export async function sampleFrames({
	source,
	times,
	signal,
	onProgress,
}: {
	source: FrameSource;
	times: number[];
	signal?: AbortSignal;
	onProgress?: (fraction: number) => void;
}): Promise<{ times: number[]; frames: Uint8ClampedArray[] }> {
	const frames: Uint8ClampedArray[] = [];
	for (let index = 0; index < times.length; index += 1) {
		if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
		await source.seek(times[index]);
		frames.push(source.draw());
		onProgress?.((index + 1) / times.length);
	}
	return { times: [...times], frames };
}

type Sampler2D = Pick<CanvasRenderingContext2D, "drawImage" | "getImageData">;

function createSampler({
	width,
	height,
}: {
	width: number;
	height: number;
}): Sampler2D | null {
	if (typeof OffscreenCanvas === "undefined") {
		const canvas = document.createElement("canvas");
		canvas.width = width;
		canvas.height = height;
		return canvas.getContext("2d", { willReadFrequently: true });
	}
	return new OffscreenCanvas(width, height).getContext("2d", {
		willReadFrequently: true,
	});
}

/** Draws frames by seeking a real video element onto a 2D canvas. */
export function videoFrameSource({
	video,
	width,
	height,
}: {
	video: HTMLVideoElement;
	width: number;
	height: number;
}): FrameSource {
	const context = createSampler({ width, height });
	if (!context) throw new Error("Frame sampling needs a 2D canvas");

	return {
		seek(seconds) {
			return new Promise<void>((resolve, reject) => {
				const onSeeked = () => {
					video.removeEventListener("error", onError);
					resolve();
				};
				const onError = () => {
					video.removeEventListener("seeked", onSeeked);
					reject(new Error("Video seek failed"));
				};
				video.addEventListener("seeked", onSeeked, { once: true });
				video.addEventListener("error", onError, { once: true });
				video.currentTime = seconds;
			});
		},
		draw() {
			context.drawImage(video, 0, 0, width, height);
			return context.getImageData(0, 0, width, height).data;
		},
	};
}
