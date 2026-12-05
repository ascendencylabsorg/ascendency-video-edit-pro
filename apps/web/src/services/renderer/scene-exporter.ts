import EventEmitter from "eventemitter3";

import {
	Output,
	Mp4OutputFormat,
	MovOutputFormat,
	WebMOutputFormat,
	BufferTarget,
	CanvasSource,
	AudioBufferSource,
	QUALITY_LOW,
	QUALITY_MEDIUM,
	QUALITY_HIGH,
	QUALITY_VERY_HIGH,
} from "mediabunny";
import type { FrameRate } from "opencut-wasm";
import { mediaTimeToSeconds } from "opencut-wasm";
import { TICKS_PER_SECOND, mediaTime, type MediaTime } from "@/wasm";
import { frameRateToFloat } from "@/fps/utils";
import type { RootNode } from "./nodes/root-node";
import type { ExportFormat, ExportQuality, ExportRange } from "@/export";
import { frameTimes } from "@/export/range";
import { splitViewRects } from "@/export/split-view";
import {
	canFallBackToOpus,
	preferredAudioCodecFor,
	videoCodecFor,
} from "@/export/container";
import { CanvasRenderer } from "./canvas-renderer";

/** Paint a "Before"/"After" tag over its half of a split-view frame. */
function drawSplitViewLabel({
	context,
	text,
	align,
	outputWidth,
	outputHeight,
}: {
	context: CanvasRenderingContext2D;
	text: string;
	align: "left" | "right";
	outputWidth: number;
	outputHeight: number;
}) {
	const fontSize = Math.round(outputHeight * 0.03);
	const paddingX = Math.round(fontSize * 0.5);
	const paddingY = Math.round(fontSize * 0.35);
	const margin = Math.round(fontSize * 0.75);

	context.font = `${fontSize}px sans-serif`;
	context.textBaseline = "top";
	context.textAlign = "left";

	const boxWidth = context.measureText(text).width + paddingX * 2;
	const boxHeight = fontSize + paddingY * 2;
	const x = align === "left" ? margin : outputWidth - margin - boxWidth;
	const y = margin;

	context.fillStyle = "rgba(0, 0, 0, 0.5)";
	context.beginPath();
	context.roundRect(x, y, boxWidth, boxHeight, fontSize * 0.4);
	context.fill();

	context.fillStyle = "#ffffff";
	context.fillText(text, x + paddingX, y + paddingY);
}

/** Compose one split-view frame: input on the left, result on the right. */
function drawSplitViewFrame({
	context,
	input,
	result,
	outputWidth,
	outputHeight,
}: {
	context: CanvasRenderingContext2D;
	input: HTMLCanvasElement;
	result: HTMLCanvasElement;
	outputWidth: number;
	outputHeight: number;
}) {
	const output = splitViewRects({ width: outputWidth, height: outputHeight });
	const inputRects = splitViewRects({
		width: input.width,
		height: input.height,
	});
	const resultRects = splitViewRects({
		width: result.width,
		height: result.height,
	});

	context.drawImage(
		input,
		inputRects.left.x,
		0,
		inputRects.left.width,
		inputRects.height,
		output.left.x,
		0,
		output.left.width,
		output.height,
	);
	context.drawImage(
		result,
		resultRects.right.x,
		0,
		resultRects.right.width,
		resultRects.height,
		output.right.x,
		0,
		output.right.width,
		output.height,
	);

	context.fillStyle = "#ffffff";
	context.fillRect(output.divider.x, 0, output.divider.width, output.height);

	drawSplitViewLabel({
		context,
		text: "Before",
		align: "left",
		outputWidth,
		outputHeight,
	});
	drawSplitViewLabel({
		context,
		text: "After",
		align: "right",
		outputWidth,
		outputHeight,
	});
}

type ExportParams = {
	width: number;
	height: number;
	outputWidth?: number;
	outputHeight?: number;
	fps: FrameRate;
	format: ExportFormat;
	quality: ExportQuality;
	shouldIncludeAudio?: boolean;
	audioBuffer?: AudioBuffer;
	range?: ExportRange;
};

const qualityMap = {
	low: QUALITY_LOW,
	medium: QUALITY_MEDIUM,
	high: QUALITY_HIGH,
	very_high: QUALITY_VERY_HIGH,
};

export type SceneExporterEvents = {
	progress: [progress: number];
	complete: [buffer: ArrayBuffer];
	error: [error: Error];
	cancelled: [];
};

export class SceneExporter extends EventEmitter<SceneExporterEvents> {
	private renderer: CanvasRenderer;
	private outputWidth: number;
	private outputHeight: number;
	private format: ExportFormat;
	private quality: ExportQuality;
	private shouldIncludeAudio: boolean;
	private audioBuffer?: AudioBuffer;
	private range?: ExportRange;

	private isCancelled = false;

	constructor({
		width,
		height,
		outputWidth,
		outputHeight,
		fps,
		format,
		quality,
		shouldIncludeAudio,
		audioBuffer,
		range,
	}: ExportParams) {
		super();
		this.renderer = new CanvasRenderer({
			width,
			height,
			fps,
		});
		this.outputWidth = outputWidth ?? width;
		this.outputHeight = outputHeight ?? height;

		this.format = format;
		this.quality = quality;
		this.shouldIncludeAudio = shouldIncludeAudio ?? false;
		this.audioBuffer = audioBuffer;
		this.range = range;
	}

	cancel(): void {
		this.isCancelled = true;
	}

	async export({
		rootNode,
		compareNode,
	}: {
		rootNode: RootNode;
		compareNode?: RootNode;
	}): Promise<ArrayBuffer | null> {
		const fps = this.renderer.fps;
		const fpsFloat = frameRateToFloat(fps);
		const ticksPerFrame = Math.round(
			(TICKS_PER_SECOND * fps.denominator) / fps.numerator,
		);
		const frameCount = Math.floor(rootNode.duration / ticksPerFrame);

		const outputFormat =
			this.format === "webm"
				? new WebMOutputFormat()
				: this.format === "mov"
					? new MovOutputFormat()
					: new Mp4OutputFormat();

		const output = new Output({
			format: outputFormat,
			target: new BufferTarget(),
		});

		const isScaled =
			this.outputWidth !== this.renderer.width ||
			this.outputHeight !== this.renderer.height;

		let scaledCtx: CanvasRenderingContext2D | null = null;
		let composeCtx: CanvasRenderingContext2D | null = null;
		let inputFrame: HTMLCanvasElement | null = null;
		let resultFrame: HTMLCanvasElement | null = null;
		let sourceCanvas = this.renderer.getOutputCanvas();
		const compareRenderer = compareNode
			? new CanvasRenderer({
					width: this.renderer.width,
					height: this.renderer.height,
					fps: this.renderer.fps,
				})
			: null;
		if (compareRenderer) {
			const compose = document.createElement("canvas");
			compose.width = this.outputWidth;
			compose.height = this.outputHeight;
			composeCtx = compose.getContext("2d");
			if (!composeCtx) throw new Error("Export canvas unavailable");
			composeCtx.imageSmoothingEnabled = true;
			composeCtx.imageSmoothingQuality = "high";
			sourceCanvas = compose;

			// The compositor paints into one shared canvas, so each scene's frame
			// is copied out before the next scene is rendered.
			inputFrame = document.createElement("canvas");
			inputFrame.width = this.renderer.width;
			inputFrame.height = this.renderer.height;
			resultFrame = document.createElement("canvas");
			resultFrame.width = this.renderer.width;
			resultFrame.height = this.renderer.height;
		} else if (isScaled) {
			const scaled = document.createElement("canvas");
			scaled.width = this.outputWidth;
			scaled.height = this.outputHeight;
			scaledCtx = scaled.getContext("2d");
			if (!scaledCtx) throw new Error("Export canvas unavailable");
			scaledCtx.imageSmoothingEnabled = true;
			scaledCtx.imageSmoothingQuality = "high";
			sourceCanvas = scaled;
		}

		const videoSource = new CanvasSource(sourceCanvas, {
			codec: videoCodecFor({ format: this.format }),
			bitrate: qualityMap[this.quality],
		});

		output.addVideoTrack(videoSource, { frameRate: fpsFloat });

		let audioSource: AudioBufferSource | null = null;
		if (this.shouldIncludeAudio && this.audioBuffer) {
			let audioCodec: "aac" | "opus" = preferredAudioCodecFor({
				format: this.format,
			});

			if (audioCodec === "aac" && typeof AudioEncoder !== "undefined") {
				const { supported } = await AudioEncoder.isConfigSupported({
					codec: "mp4a.40.2",
					sampleRate: this.audioBuffer.sampleRate,
					numberOfChannels: this.audioBuffer.numberOfChannels,
					bitrate: 192000,
				});
				if (!supported) {
					if (!canFallBackToOpus({ format: this.format })) {
						throw new Error(
							"This browser cannot encode AAC audio, which MOV needs. Choose MP4 or turn audio off.",
						);
					}
					audioCodec = "opus";
				}
			}

			audioSource = new AudioBufferSource({
				codec: audioCodec,
				bitrate: qualityMap[this.quality],
			});
			output.addAudioTrack(audioSource);
		}

		await output.start();

		if (audioSource && this.audioBuffer) {
			await audioSource.add(this.audioBuffer);
			audioSource.close();
		}

		const rangeFrameTimes = this.range
			? frameTimes({ range: this.range, ticksPerFrame })
			: null;
		const totalFrames = rangeFrameTimes ? rangeFrameTimes.length : frameCount;

		for (let i = 0; i < totalFrames; i++) {
			if (this.isCancelled) {
				await output.cancel();
				this.emit("cancelled");
				return null;
			}

			const timeTicks: MediaTime = rangeFrameTimes
				? rangeFrameTimes[i]
				: mediaTime({ ticks: i * ticksPerFrame });
			const timeSeconds = mediaTimeToSeconds({ time: timeTicks });
			if (
				compareRenderer &&
				compareNode &&
				composeCtx &&
				inputFrame &&
				resultFrame
			) {
				await this.renderer.renderToCanvas({
					node: rootNode,
					time: timeTicks,
					targetCanvas: resultFrame,
				});
				await compareRenderer.renderToCanvas({
					node: compareNode,
					time: timeTicks,
					targetCanvas: inputFrame,
				});
				drawSplitViewFrame({
					context: composeCtx,
					input: inputFrame,
					result: resultFrame,
					outputWidth: this.outputWidth,
					outputHeight: this.outputHeight,
				});
			} else {
				await this.renderer.render({ node: rootNode, time: timeTicks });
				if (scaledCtx) {
					scaledCtx.drawImage(
						this.renderer.getOutputCanvas(),
						0,
						0,
						this.outputWidth,
						this.outputHeight,
					);
				}
			}
			await videoSource.add(timeSeconds, 1 / fpsFloat);

			this.emit("progress", i / totalFrames);
		}

		if (this.isCancelled) {
			await output.cancel();
			this.emit("cancelled");
			return null;
		}

		videoSource.close();
		await output.finalize();
		this.emit("progress", 1);

		const buffer = output.target.buffer;
		if (!buffer) {
			this.emit("error", new Error("Failed to export video"));
			return null;
		}

		this.emit("complete", buffer);
		return buffer;
	}
}
