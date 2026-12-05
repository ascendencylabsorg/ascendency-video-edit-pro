import { ALL_FORMATS, BlobSource, Input, VideoSampleSink } from "mediabunny";

function canvasToPngBlob({
	canvas,
}: {
	canvas: HTMLCanvasElement;
}): Promise<Blob> {
	return new Promise((resolve, reject) => {
		canvas.toBlob((blob) => {
			if (blob) {
				resolve(blob);
				return;
			}
			reject(new Error("That frame could not be read"));
		}, "image/png");
	});
}

/**
 * Decodes the frame at `seconds` and returns it as a full-size PNG File, ready
 * to be added to the project's media like any other image.
 */
export async function grabVideoFrame({
	file,
	seconds,
}: {
	file: File;
	seconds: number;
}): Promise<File> {
	const input = new Input({
		source: new BlobSource(file),
		formats: ALL_FORMATS,
	});

	try {
		const videoTrack = await input.getPrimaryVideoTrack();
		if (!videoTrack) {
			throw new Error("That frame could not be read");
		}

		const sink = new VideoSampleSink(videoTrack);
		const sample = await sink.getSample(seconds);
		if (!sample) {
			throw new Error("That frame could not be read");
		}

		try {
			const width = videoTrack.displayWidth;
			const height = videoTrack.displayHeight;
			const canvas = document.createElement("canvas");
			canvas.width = width;
			canvas.height = height;
			const context = canvas.getContext("2d");
			if (!context) {
				throw new Error("That frame could not be read");
			}

			sample.draw(context, 0, 0, width, height);
			const blob = await canvasToPngBlob({ canvas });
			return new File([blob], "freeze-frame.png", { type: "image/png" });
		} finally {
			sample.close();
		}
	} finally {
		input.dispose();
	}
}
