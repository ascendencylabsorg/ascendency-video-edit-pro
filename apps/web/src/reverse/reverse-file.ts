import {
	ALL_FORMATS,
	AudioBufferSink,
	AudioBufferSource,
	BlobSource,
	BufferTarget,
	CanvasSource,
	Input,
	Mp4OutputFormat,
	Output,
	QUALITY_HIGH,
	VideoSampleSink,
} from "mediabunny";
import {
	canFallBackToOpus,
	preferredAudioCodecFor,
	videoCodecFor,
} from "@/export/container";
import {
	chunkRanges,
	reversedFrameTimes,
	reversedName,
	REVERSE_REFUSAL_MESSAGES,
	reverseChannels,
} from "./plan";

/** Decodes the clip's audio for [startSeconds, endSeconds] and reverses it. */
async function decodeReversedAudio({
	input,
	startSeconds,
	endSeconds,
}: {
	input: Input;
	startSeconds: number;
	endSeconds: number;
}): Promise<AudioBuffer | null> {
	const audioTrack = await input.getPrimaryAudioTrack();
	if (!audioTrack) return null;

	const sink = new AudioBufferSink(audioTrack);
	const chunks: Array<{ buffer: AudioBuffer; timestamp: number }> = [];
	for await (const wrapped of sink.buffers(startSeconds, endSeconds)) {
		chunks.push({ buffer: wrapped.buffer, timestamp: wrapped.timestamp });
	}

	const first = chunks[0];
	if (!first) return null;

	const sampleRate = first.buffer.sampleRate;
	const numberOfChannels = first.buffer.numberOfChannels;
	const totalSamples = chunks.reduce(
		(sum, chunk) => sum + chunk.buffer.length,
		0,
	);
	const joined = Array.from(
		{ length: numberOfChannels },
		() => new Float32Array(totalSamples),
	);

	let offset = 0;
	for (const chunk of chunks) {
		for (let channel = 0; channel < numberOfChannels; channel++) {
			joined[channel].set(chunk.buffer.getChannelData(channel), offset);
		}
		offset += chunk.buffer.length;
	}

	// The first decoded chunk may start before the clip does; skip to it.
	const startSample = Math.max(
		0,
		Math.round((startSeconds - first.timestamp) * sampleRate),
	);
	const endSample = Math.round((endSeconds - first.timestamp) * sampleRate);
	const visible = joined.map((channel) =>
		channel.slice(startSample, endSample),
	);
	const channels = reverseChannels({ channels: visible });
	const length = channels[0]?.length ?? 0;
	if (length === 0) return null;

	const reversed = new AudioBuffer({
		length,
		numberOfChannels,
		sampleRate,
	});
	channels.forEach((channel, index) => {
		reversed.getChannelData(index).set(channel);
	});
	return reversed;
}

/**
 * Writes a reversed copy of the clip's [startSeconds, endSeconds] range as a
 * new MP4 file. Frames are decoded one second at a time and drawn onto a
 * canvas in reverse, so only that much decoded video is ever in memory.
 */
export async function reverseVideoFile({
	file,
	startSeconds,
	endSeconds,
	onProgress,
	signal,
}: {
	file: File;
	startSeconds: number;
	endSeconds: number;
	onProgress?: (progress: number) => void;
	signal?: AbortSignal;
}): Promise<File> {
	const input = new Input({
		source: new BlobSource(file),
		formats: ALL_FORMATS,
	});

	try {
		const videoTrack = await input.getPrimaryVideoTrack();
		if (!videoTrack) {
			throw new Error(REVERSE_REFUSAL_MESSAGES["not-video"]);
		}

		const width = videoTrack.displayWidth;
		const height = videoTrack.displayHeight;
		const packetStats = await videoTrack.computePacketStats(100);
		const fps = Math.min(
			60,
			Math.max(1, Math.round(packetStats.averagePacketRate)),
		);

		const canvas = document.createElement("canvas");
		canvas.width = width;
		canvas.height = height;
		const context = canvas.getContext("2d");
		if (!context) throw new Error("Reverse needs a 2D canvas");

		const output = new Output({
			format: new Mp4OutputFormat(),
			target: new BufferTarget(),
		});
		const videoSource = new CanvasSource(canvas, {
			codec: videoCodecFor({ format: "mp4" }),
			bitrate: QUALITY_HIGH,
		});
		output.addVideoTrack(videoSource, { frameRate: fps });

		const audioBuffer = await decodeReversedAudio({
			input,
			startSeconds,
			endSeconds,
		});
		let audioSource: AudioBufferSource | null = null;
		if (audioBuffer) {
			let audioCodec: "aac" | "opus" = preferredAudioCodecFor({
				format: "mp4",
			});
			if (audioCodec === "aac" && typeof AudioEncoder !== "undefined") {
				const { supported } = await AudioEncoder.isConfigSupported({
					codec: "mp4a.40.2",
					sampleRate: audioBuffer.sampleRate,
					numberOfChannels: audioBuffer.numberOfChannels,
					bitrate: 192000,
				});
				if (!supported && canFallBackToOpus({ format: "mp4" })) {
					audioCodec = "opus";
				}
			}

			audioSource = new AudioBufferSource({
				codec: audioCodec,
				bitrate: QUALITY_HIGH,
			});
			output.addAudioTrack(audioSource);
		}

		await output.start();

		if (audioSource && audioBuffer) {
			await audioSource.add(audioBuffer);
			audioSource.close();
		}

		const times = reversedFrameTimes({ startSeconds, endSeconds, fps });
		const sink = new VideoSampleSink(videoTrack);
		// chunkRanges comes back end-first; walk it in playback order so the
		// encoder receives timestamps in increasing order.
		const ranges = [
			...chunkRanges({ count: times.length, chunk: fps }),
		].reverse();

		let outputIndex = 0;
		let wroteFrame = false;
		for (const range of ranges) {
			// Requested source times for this chunk, ascending: times are
			// descending in playback order, so reverse the slice.
			const requested = times.slice(range.from, range.to).reverse();
			const first = requested[0];
			const last = requested[requested.length - 1];

			// Decode the contiguous source range in forward time order. Start a
			// frame early so the frame covering the chunk's first time is
			// yielded too.
			const decoded: Array<{ timestamp: number; bitmap: ImageBitmap }> = [];
			for await (const sample of sink.samples(
				first - 1 / fps,
				last + 1 / fps,
			)) {
				const frame = sample.toVideoFrame();
				try {
					decoded.push({
						timestamp: sample.timestamp,
						bitmap: await createImageBitmap(frame),
					});
				} finally {
					frame.close();
					sample.close();
				}
			}

			try {
				// Match each requested time to the last frame starting at or
				// before it, like getSample would.
				const bitmaps: Array<ImageBitmap | null> = [];
				let cursor = 0;
				for (const timestamp of requested) {
					while (
						cursor < decoded.length &&
						decoded[cursor].timestamp <= timestamp + 1e-6
					) {
						cursor += 1;
					}
					bitmaps.push(cursor > 0 ? decoded[cursor - 1].bitmap : null);
				}

				// Draw them in reverse order, so the clip plays back backwards.
				for (let index = bitmaps.length - 1; index >= 0; index--) {
					const bitmap = bitmaps[index];
					if (bitmap) {
						context.drawImage(bitmap, 0, 0, width, height);
						wroteFrame = true;
					} else if (wroteFrame) {
						// A missing source frame repeats the previous picture, so the
						// encoder still receives one frame per source frame.
						context.drawImage(canvas, 0, 0, width, height);
					} else {
						context.fillStyle = "#000";
						context.fillRect(0, 0, width, height);
					}

					await videoSource.add(outputIndex / fps, 1 / fps);
					outputIndex += 1;
					onProgress?.(outputIndex / times.length);

					if (signal?.aborted) {
						await output.cancel();
						throw new DOMException("Reverse cancelled", "AbortError");
					}
				}
			} finally {
				for (const { bitmap } of decoded) {
					bitmap.close();
				}
			}
		}

		videoSource.close();
		await output.finalize();

		const buffer = output.target.buffer;
		if (!buffer) throw new Error("Could not reverse this clip");

		return new File([buffer], reversedName({ name: file.name }), {
			type: "video/mp4",
		});
	} finally {
		input.dispose();
	}
}
